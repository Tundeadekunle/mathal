import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { getAuthUserFromRequest } from "@/lib/auth";
import { formatTermDateDisplay } from "@/lib/term-dates";

export const dynamic = "force-dynamic";

const DEFAULT_TIMES_SCHOOL_OPENED = 120;
const DEFAULT_RESUMPTION_DATE = "January 12, 2026";

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const session = (searchParams.get("session") || "2024/2025").trim();
    const term = (searchParams.get("term") || "First Term").trim();

    const existing = await prisma.termSettings.findUnique({
      where: {
        session_term: {
          session,
          term,
        },
      },
    });

    return NextResponse.json({
      success: true,
      settings: {
        session,
        term,
        vacationDate: existing?.vacationDate || "",
        resumptionDate: existing?.resumptionDate || DEFAULT_RESUMPTION_DATE,
        timesSchoolOpened: existing?.timesSchoolOpened ?? DEFAULT_TIMES_SCHOOL_OPENED,
        updatedBy: existing?.updatedBy || null,
        updatedAt: existing?.updatedAt || null,
        isConfigured: Boolean(existing),
      },
    });
  } catch (error: any) {
    console.error("Error fetching term settings:", error);
    return NextResponse.json(
      { error: error.message || "Failed to fetch term settings from Neon DB." },
      { status: 500 }
    );
  }
}

async function handleSaveTermSettings(req: Request) {
  try {
    const authUser = await getAuthUserFromRequest(req);
    if (!authUser) {
      return NextResponse.json(
        { error: "Authentication required. Please sign in as a teacher or administrator." },
        { status: 401 }
      );
    }

    if (authUser.role !== "TEACHER" && authUser.role !== "ADMIN") {
      return NextResponse.json(
        {
          error:
            "Forbidden. Only teachers and administrators can update vacation date, resumption date, and number of times school opened.",
        },
        { status: 403 }
      );
    }

    const body = await req.json();
    const session = typeof body.session === "string" ? body.session.trim() : "";
    const term = typeof body.term === "string" ? body.term.trim() : "";

    if (!session || !term) {
      return NextResponse.json(
        { error: "Academic session and term are required." },
        { status: 400 }
      );
    }

    const rawDays = Number(body.timesSchoolOpened);
    if (!Number.isFinite(rawDays) || !Number.isInteger(rawDays) || rawDays < 1 || rawDays > 366) {
      return NextResponse.json(
        { error: "Number of times school opened must be a whole number between 1 and 366." },
        { status: 400 }
      );
    }

    const formattedVacation =
      typeof body.vacationDate === "string" && body.vacationDate.trim()
        ? formatTermDateDisplay(body.vacationDate)
        : null;

    const formattedResumption =
      typeof body.resumptionDate === "string" && body.resumptionDate.trim()
        ? formatTermDateDisplay(body.resumptionDate)
        : null;

    const updatedBy = `${authUser.name} (${authUser.role})`;

    const { saved, syncedReportsCount } = await prisma.$transaction(
      async (tx) => {
        const upserted = await tx.termSettings.upsert({
          where: {
            session_term: {
              session,
              term,
            },
          },
          create: {
            session,
            term,
            vacationDate: formattedVacation,
            resumptionDate: formattedResumption,
            timesSchoolOpened: rawDays,
            updatedBy,
          },
          update: {
            vacationDate: formattedVacation,
            resumptionDate: formattedResumption,
            timesSchoolOpened: rawDays,
            updatedBy,
          },
        });

        // Keep existing TermReport records for this session & term synchronized
        const reportUpdateData: Record<string, any> = {
          timesSchoolOpened: rawDays,
          vacationDate: formattedVacation,
        };
        if (formattedResumption !== null) {
          reportUpdateData.nextTermBegins = formattedResumption;
        }

        const synced = await tx.termReport.updateMany({
          where: {
            session,
            term,
          },
          data: reportUpdateData,
        });

        return { saved: upserted, syncedReportsCount: synced.count };
      },
      { maxWait: 15000, timeout: 25000 }
    );

    return NextResponse.json({
      success: true,
      settings: {
        session: saved.session,
        term: saved.term,
        vacationDate: saved.vacationDate || "",
        resumptionDate: saved.resumptionDate || "",
        timesSchoolOpened: saved.timesSchoolOpened,
        updatedBy: saved.updatedBy,
        updatedAt: saved.updatedAt,
        isConfigured: true,
      },
      syncedReportsCount,
      message: `Saved ${session} (${term}) calendar settings: ${saved.timesSchoolOpened} school days.`,
    });
  } catch (error: any) {
    console.error("Error saving term settings:", error);
    return NextResponse.json(
      { error: error.message || "Failed to save term settings to Neon DB." },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  return handleSaveTermSettings(req);
}

export async function POST(req: Request) {
  return handleSaveTermSettings(req);
}
