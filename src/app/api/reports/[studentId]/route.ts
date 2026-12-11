import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { AFFECTIVE_DOMAINS, PSYCHOMOTOR_DOMAINS } from "@/lib/grading";
import { formatTermDateDisplay } from "@/lib/term-dates";
import { getAuthUserFromRequest } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ studentId: string }> }
) {
  try {
    const { studentId } = await params;
    const { searchParams } = new URL(req.url);
    const session = searchParams.get("session") || "2024/2025";
    const term = searchParams.get("term") || "First Term";

    // Find student
    const student = await prisma.student.findFirst({
      where: {
        OR: [
          { id: studentId },
          { admissionNo: { equals: studentId, mode: "insensitive" } },
        ],
      },
    });

    if (!student) {
      return NextResponse.json({ error: "Student not found." }, { status: 404 });
    }

    // Student's scores in this session & term
    const scores = await prisma.scoreRecord.findMany({
      where: {
        studentId: student.id,
        session,
        term,
      },
      include: {
        subject: true,
      },
      orderBy: { subject: { name: "asc" } },
    });

    const totalScore = scores.reduce((sum, s) => sum + s.total, 0);
    const averageScore = scores.length > 0 ? Math.round((totalScore / scores.length) * 10) / 10 : 0;

    // Find classmates in the same classLevel and arm to compute class rank
    const peers = await prisma.student.findMany({
      where: {
        classLevel: student.classLevel,
        arm: student.arm,
      },
      select: { id: true },
    });

    const peerIds = peers.map((p) => p.id);

    // Get scores for all peers in this session & term
    const peerScores = await prisma.scoreRecord.findMany({
      where: {
        studentId: { in: peerIds },
        session,
        term,
      },
      select: {
        studentId: true,
        total: true,
      },
    });

    // Sum totals per peer
    const peerTotalsMap: Record<string, number> = {};
    peerIds.forEach((id) => {
      peerTotalsMap[id] = 0;
    });
    peerScores.forEach((ps) => {
      peerTotalsMap[ps.studentId] = (peerTotalsMap[ps.studentId] || 0) + ps.total;
    });

    const peerRanks = Object.entries(peerTotalsMap)
      .map(([id, sum]) => ({ id, sum }))
      .sort((a, b) => b.sum - a.sum);

    const rankIdx = peerRanks.findIndex((p) => p.id === student.id);
    const position = rankIdx >= 0 ? rankIdx + 1 : 1;

    // Attendance stats
    const attendances = await prisma.attendance.findMany({
      where: { studentId: student.id },
    });

    const timesPresent = attendances.filter(
      (a) => a.status === "PRESENT" || a.status === "LATE"
    ).length || 116;
    const timesAbsent = attendances.filter((a) => a.status === "ABSENT").length || 4;

    // Check for existing persisted teacher-evaluated report and shared term settings in Neon DB
    const [existingTermReport, termSettings] = await Promise.all([
      prisma.termReport.findUnique({
        where: {
          studentId_session_term: {
            studentId: student.id,
            session,
            term,
          },
        },
      }),
      prisma.termSettings
        .findUnique({
          where: {
            session_term: {
              session,
              term,
            },
          },
        })
        .catch(() => null),
    ]);

    // 1. Affective Domain Ratings:
    // If teacher already rated in Neon DB, use the teacher's ratings.
    // Otherwise, generate standard defaults across all AFFECTIVE_DOMAINS.
    const affectiveRating: Record<string, number> = {};
    let savedAffective: Record<string, number> = {};
    if (existingTermReport?.affectiveRating) {
      try {
        savedAffective = JSON.parse(existingTermReport.affectiveRating);
      } catch {
        // fallback
      }
    }
    AFFECTIVE_DOMAINS.forEach((trait) => {
      affectiveRating[trait] = typeof savedAffective[trait] === "number" ? savedAffective[trait] : 5;
    });

    // 2. Psychomotor Domain Ratings:
    // If teacher already rated in Neon DB, use the teacher's ratings.
    // Otherwise, generate standard defaults across all PSYCHOMOTOR_DOMAINS.
    const psychomotorRating: Record<string, number> = {};
    let savedPsychomotor: Record<string, number> = {};
    if (existingTermReport?.psychomotorRating) {
      try {
        savedPsychomotor = JSON.parse(existingTermReport.psychomotorRating);
      } catch {
        // fallback
      }
    }
    PSYCHOMOTOR_DOMAINS.forEach((skill) => {
      psychomotorRating[skill] = typeof savedPsychomotor[skill] === "number" ? savedPsychomotor[skill] : 5;
    });

    let teacherRemark = existingTermReport?.teacherRemark || "";
    if (!teacherRemark) {
      if (averageScore < 50) {
        teacherRemark = "Shows potential but needs to dedicate more hours to study and complete homework.";
      } else if (averageScore < 70) {
        teacherRemark = "A good performance with room for greater excellence in analytical subjects.";
      } else {
        teacherRemark = "An exceptionally brilliant, diligent and well-behaved pupil. Has maintained top academic standards.";
      }
    }

    let principalRemark = existingTermReport?.principalRemark || "";
    if (!principalRemark) {
      if (averageScore < 50) {
        principalRemark = "Has to sit up next term. Extra tutoring strongly advised.";
      } else if (averageScore < 70) {
        principalRemark = "Commendable progress. Maintain consistency next term.";
      } else {
        principalRemark = "Outstanding terminal performance! Keep up this exemplary diligence and dedication.";
      }
    }

    const report = {
      id: existingTermReport?.id || `rep_${student.id}_${session.replace("/", "_")}_${term.replace(/\s+/g, "_")}`,
      studentId: student.id,
      studentName: `${student.firstName} ${student.lastName} ${student.otherName || ""}`.trim(),
      admissionNo: student.admissionNo,
      section: student.section,
      session,
      term,
      classLevel: student.classLevel,
      arm: student.arm,
      totalScore,
      averageScore,
      position,
      totalStudents: peers.length || 1,
      timesSchoolOpened:
        existingTermReport?.timesSchoolOpened ?? termSettings?.timesSchoolOpened ?? 120,
      timesPresent,
      timesAbsent,
      teacherRemark,
      principalRemark,
      vacationDate: existingTermReport?.vacationDate || termSettings?.vacationDate || "",
      nextTermBegins:
        existingTermReport?.nextTermBegins || termSettings?.resumptionDate || "January 12, 2026",
      affectiveRating,
      psychomotorRating,
      hasTeacherEvaluated: Boolean(existingTermReport?.affectiveRating || existingTermReport?.psychomotorRating),
      resultsApproved: Boolean((student as any).resultsApproved),
      resultsApprovedBy: (student as any).resultsApprovedBy || null,
      resultsApprovedAt: (student as any).resultsApprovedAt || null,
      scores: scores.map((s) => ({
        id: s.id,
        subjectId: s.subjectId,
        subjectName: s.subject.name,
        ca1: s.ca1,
        ca2: s.ca2,
        exam: s.exam,
        total: s.total,
        grade: s.grade,
        remark: s.remark,
      })),
    };

    return NextResponse.json(
      { success: true, report, student },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (error: any) {
    console.error("Error generating report:", error);
    return NextResponse.json(
      { error: error.message || "Failed to generate report from Neon DB." },
      { status: 500 }
    );
  }
}

// Teacher & Admin Endpoint to Pick & Save Affective and Psychomotor Domain Ratings
export async function POST(
  req: Request,
  { params }: { params: Promise<{ studentId: string }> }
) {
  try {
    const { studentId } = await params;

    // 1. Session & Role Verification
    const nextHeaders: any = await import("next/headers");
    const cookieStore = await nextHeaders.cookies();
    const sessionCookie = cookieStore?.get?.("mathal_session")?.value;

    if (!sessionCookie) {
      return NextResponse.json(
        { error: "Authentication required. Please log in as a teacher or administrator." },
        { status: 401 }
      );
    }

    let sessionData: any;
    try {
      sessionData = JSON.parse(sessionCookie);
    } catch {
      return NextResponse.json({ error: "Invalid session." }, { status: 401 });
    }

    if (!sessionData?.id) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }

    // Check user in Neon DB
    const authUser = await prisma.user.findUnique({
      where: { id: sessionData.id },
      select: { id: true, role: true, name: true },
    });

    if (!authUser || (authUser.role !== "TEACHER" && authUser.role !== "ADMIN")) {
      return NextResponse.json(
        { error: "Forbidden. Only teachers and administrators are authorized to evaluate and pick ratings for affective and psychomotor domains." },
        { status: 403 }
      );
    }

    // 2. Find Student
    const student = await prisma.student.findFirst({
      where: {
        OR: [
          { id: studentId },
          { admissionNo: { equals: studentId, mode: "insensitive" } },
        ],
      },
    });

    if (!student) {
      return NextResponse.json({ error: "Student record not found." }, { status: 404 });
    }

    const body = await req.json();
    const {
      session = "2024/2025",
      term = "First Term",
      teacherRemark,
      principalRemark,
      vacationDate,
      nextTermBegins,
      timesSchoolOpened,
    } = body;
    const affectiveRating = body.affectiveRating || body.affectiveRatings;
    const psychomotorRating = body.psychomotorRating || body.psychomotorRatings;

    // Validate optional timesSchoolOpened
    let cleanTimesSchoolOpened: number | undefined;
    if (timesSchoolOpened !== undefined && timesSchoolOpened !== null && timesSchoolOpened !== "") {
      const parsedDays = Number(timesSchoolOpened);
      if (!Number.isFinite(parsedDays) || !Number.isInteger(parsedDays) || parsedDays < 1 || parsedDays > 366) {
        return NextResponse.json(
          { error: "Number of times school opened must be a whole number between 1 and 366." },
          { status: 400 }
        );
      }
      cleanTimesSchoolOpened = parsedDays;
    }

    const cleanVacationDate =
      vacationDate !== undefined
        ? typeof vacationDate === "string" && vacationDate.trim()
          ? formatTermDateDisplay(vacationDate)
          : null
        : undefined;

    const cleanNextTermBegins =
      nextTermBegins !== undefined
        ? typeof nextTermBegins === "string" && nextTermBegins.trim()
          ? formatTermDateDisplay(nextTermBegins)
          : null
        : undefined;

    // Load shared TermSettings defaults for this session & term
    const termSettings = await prisma.termSettings
      .findUnique({
        where: {
          session_term: {
            session,
            term,
          },
        },
      })
      .catch(() => null);

    // Compute academic scores & totals
    const scores = await prisma.scoreRecord.findMany({
      where: { studentId: student.id, session, term },
    });
    const totalScore = scores.reduce((sum, s) => sum + s.total, 0);
    const averageScore = scores.length > 0 ? Math.round((totalScore / scores.length) * 10) / 10 : 0;

    // Peers & Position
    const peers = await prisma.student.findMany({
      where: { classLevel: student.classLevel, arm: student.arm },
      select: { id: true },
    });
    const peerIds = peers.map((p) => p.id);
    const peerScores = await prisma.scoreRecord.findMany({
      where: { studentId: { in: peerIds }, session, term },
      select: { studentId: true, total: true },
    });
    const peerTotalsMap: Record<string, number> = {};
    peerIds.forEach((id) => (peerTotalsMap[id] = 0));
    peerScores.forEach((ps) => {
      peerTotalsMap[ps.studentId] = (peerTotalsMap[ps.studentId] || 0) + ps.total;
    });
    const peerRanks = Object.entries(peerTotalsMap)
      .map(([id, sum]) => ({ id, sum }))
      .sort((a, b) => b.sum - a.sum);
    const rankIdx = peerRanks.findIndex((p) => p.id === student.id);
    const position = rankIdx >= 0 ? rankIdx + 1 : 1;

    // Clean and validate ratings (clamp integers between 1 and 5)
    const cleanAffective: Record<string, number> = {};
    if (affectiveRating && typeof affectiveRating === "object") {
      Object.entries(affectiveRating).forEach(([k, v]) => {
        const num = Number(v);
        cleanAffective[k] = Math.min(5, Math.max(1, isNaN(num) ? 5 : Math.round(num)));
      });
    }

    const cleanPsychomotor: Record<string, number> = {};
    if (psychomotorRating && typeof psychomotorRating === "object") {
      Object.entries(psychomotorRating).forEach(([k, v]) => {
        const num = Number(v);
        cleanPsychomotor[k] = Math.min(5, Math.max(1, isNaN(num) ? 5 : Math.round(num)));
      });
    }

    // Persist evaluation directly to Neon DB
    const upserted = await prisma.termReport.upsert({
      where: {
        studentId_session_term: {
          studentId: student.id,
          session,
          term,
        },
      },
      create: {
        studentId: student.id,
        session,
        term,
        classLevel: student.classLevel,
        arm: student.arm,
        totalScore,
        averageScore,
        position,
        totalStudents: peers.length || 1,
        timesSchoolOpened: cleanTimesSchoolOpened ?? termSettings?.timesSchoolOpened ?? 120,
        affectiveRating: JSON.stringify(cleanAffective),
        psychomotorRating: JSON.stringify(cleanPsychomotor),
        teacherRemark: teacherRemark || null,
        principalRemark: principalRemark || null,
        vacationDate:
          cleanVacationDate !== undefined
            ? cleanVacationDate
            : termSettings?.vacationDate || null,
        nextTermBegins:
          cleanNextTermBegins !== undefined
            ? cleanNextTermBegins
            : termSettings?.resumptionDate || "January 12, 2026",
      },
      update: {
        totalScore,
        averageScore,
        position,
        totalStudents: peers.length || 1,
        affectiveRating: JSON.stringify(cleanAffective),
        psychomotorRating: JSON.stringify(cleanPsychomotor),
        ...(cleanTimesSchoolOpened !== undefined
          ? { timesSchoolOpened: cleanTimesSchoolOpened }
          : {}),
        ...(teacherRemark !== undefined ? { teacherRemark } : {}),
        ...(principalRemark !== undefined ? { principalRemark } : {}),
        ...(cleanVacationDate !== undefined ? { vacationDate: cleanVacationDate } : {}),
        ...(cleanNextTermBegins !== undefined ? { nextTermBegins: cleanNextTermBegins } : {}),
      },
    });

    return NextResponse.json({
      success: true,
      message: `Affective and Psychomotor ratings successfully saved for ${student.firstName} ${student.lastName}!`,
      report: {
        id: upserted.id,
        studentId: upserted.studentId,
        session: upserted.session,
        term: upserted.term,
        timesSchoolOpened: upserted.timesSchoolOpened,
        affectiveRating: cleanAffective,
        psychomotorRating: cleanPsychomotor,
        teacherRemark: upserted.teacherRemark,
        principalRemark: upserted.principalRemark,
        vacationDate: upserted.vacationDate || "",
        nextTermBegins: upserted.nextTermBegins || "",
      },
    });
  } catch (error: any) {
    console.error("Save report error:", error);
    return NextResponse.json(
      { error: error.message || "Failed to save teacher evaluation." },
      { status: 500 }
    );
  }
}

// Admin-only endpoint to remove a subject score record from a pupil/student's report card
export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ studentId: string }> }
) {
  try {
    const authUser = await getAuthUserFromRequest(req);
    if (!authUser) {
      return NextResponse.json(
        { error: "Authentication required. Please sign in as an administrator." },
        { status: 401 }
      );
    }

    if (authUser.role !== "ADMIN") {
      return NextResponse.json(
        { error: "Forbidden. Only administrators can remove subjects from a pupil or student's report card." },
        { status: 403 }
      );
    }

    const { studentId } = await params;
    const { searchParams } = new URL(req.url);

    let body: Record<string, any> = {};
    try {
      body = await req.json();
    } catch {
      // Query params only is valid
    }

    const scoreId = (body.scoreId || searchParams.get("scoreId") || "").trim();
    const subjectId = (body.subjectId || searchParams.get("subjectId") || "").trim();
    const sessionParam = (body.session || searchParams.get("session") || "").trim();
    const termParam = (body.term || searchParams.get("term") || "").trim();

    if (!scoreId && (!subjectId || !sessionParam || !termParam)) {
      return NextResponse.json(
        { error: "Provide either scoreId, or subjectId with session and term to remove a subject." },
        { status: 400 }
      );
    }

    // Resolve student
    const student = await prisma.student.findFirst({
      where: {
        OR: [
          { id: studentId },
          { admissionNo: { equals: studentId, mode: "insensitive" } },
        ],
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        classLevel: true,
        arm: true,
      },
    });

    if (!student) {
      return NextResponse.json({ error: "Student record not found." }, { status: 404 });
    }

    // Locate the score record ensuring it belongs to this student
    const targetScore = await prisma.scoreRecord.findFirst({
      where: scoreId
        ? { id: scoreId, studentId: student.id }
        : {
            studentId: student.id,
            subjectId,
            session: sessionParam,
            term: termParam,
          },
      include: {
        subject: {
          select: { id: true, name: true },
        },
      },
    });

    if (!targetScore) {
      return NextResponse.json(
        { error: "Subject score record not found on this student's report card." },
        { status: 404 }
      );
    }

    const recordSession = targetScore.session;
    const recordTerm = targetScore.term;

    // Delete score record and recalculate TermReport summary
    await prisma.scoreRecord.delete({
      where: { id: targetScore.id },
    });

    const remainingScores = await prisma.scoreRecord.findMany({
      where: {
        studentId: student.id,
        session: recordSession,
        term: recordTerm,
      },
      select: { total: true },
    });

    const totalScore = remainingScores.reduce((sum, s) => sum + s.total, 0);
    const averageScore =
      remainingScores.length > 0
        ? Math.round((totalScore / remainingScores.length) * 10) / 10
        : 0;

    // Recalculate class position among peers
    const peers = await prisma.student.findMany({
      where: { classLevel: student.classLevel, arm: student.arm },
      select: { id: true },
    });
    const peerIds = peers.map((p) => p.id);
    const peerScores = await prisma.scoreRecord.findMany({
      where: {
        studentId: { in: peerIds },
        session: recordSession,
        term: recordTerm,
      },
      select: { studentId: true, total: true },
    });

    const peerTotalsMap: Record<string, number> = {};
    peerIds.forEach((pid) => {
      peerTotalsMap[pid] = 0;
    });
    peerScores.forEach((ps) => {
      peerTotalsMap[ps.studentId] = (peerTotalsMap[ps.studentId] || 0) + ps.total;
    });

    const peerRanks = Object.entries(peerTotalsMap)
      .map(([pid, sum]) => ({ id: pid, sum }))
      .sort((a, b) => b.sum - a.sum);

    const rankIdx = peerRanks.findIndex((p) => p.id === student.id);
    const position = rankIdx >= 0 ? rankIdx + 1 : 1;

    await prisma.termReport.updateMany({
      where: {
        studentId: student.id,
        session: recordSession,
        term: recordTerm,
      },
      data: {
        totalScore,
        averageScore,
        position,
        totalStudents: peers.length || 1,
      },
    });

    const summary = {
      totalScore,
      averageScore,
      position,
      totalStudents: peers.length || 1,
      remainingSubjectCount: remainingScores.length,
    };

    return NextResponse.json({
      success: true,
      removedScoreId: targetScore.id,
      removedSubjectId: targetScore.subjectId,
      removedSubjectName: targetScore.subject.name,
      summary,
      message: `Removed ${targetScore.subject.name} from ${student.firstName} ${student.lastName}'s ${recordSession} (${recordTerm}) report card.`,
    });
  } catch (error: any) {
    console.error("Remove report subject error:", error);
    return NextResponse.json(
      { error: error.message || "Failed to remove subject from report card." },
      { status: 500 }
    );
  }
}
