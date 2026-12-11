import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import bcrypt from "bcryptjs";
import { Section, Gender, StudentStatus } from "@prisma/client";
import { getAuthUserFromRequest } from "@/lib/auth";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;

    const student = await prisma.student.findFirst({
      where: {
        OR: [
          { id },
          { admissionNo: { equals: id, mode: "insensitive" } },
        ],
      },
      include: {
        user: {
          select: { id: true, email: true, name: true, phone: true },
        },
      },
    });

    if (!student) {
      return NextResponse.json({ error: "Student not found." }, { status: 404 });
    }

    return NextResponse.json({ success: true, student });
  } catch (error: any) {
    console.error("Error fetching student:", error);
    return NextResponse.json(
      { error: error.message || "Failed to fetch student from Neon DB." },
      { status: 500 }
    );
  }
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    // 1. Verify authentication & role (only ADMIN and TEACHER can edit student profiles)
    const authUser = await getAuthUserFromRequest(req);
    if (!authUser) {
      return NextResponse.json(
        { error: "Authentication required. Please sign in as a teacher or administrator." },
        { status: 401 }
      );
    }

    if (authUser.role !== "ADMIN" && authUser.role !== "TEACHER") {
      return NextResponse.json(
        { error: "Forbidden. Only teachers and administrators can edit pupil or student profiles." },
        { status: 403 }
      );
    }

    const { id } = await params;
    const body = await req.json();

    // 2. Verify student exists (including linked User account)
    const existing = await prisma.student.findFirst({
      where: {
        OR: [
          { id },
          { admissionNo: { equals: id, mode: "insensitive" } },
        ],
      },
      include: {
        user: {
          select: { id: true, email: true, name: true, phone: true },
        },
      },
    });

    if (!existing) {
      return NextResponse.json({ error: "Student not found." }, { status: 404 });
    }

    const updateData: any = {};
    const userUpdateData: any = {};

    // 3. Validate and map Student fields
    if (body.passportPhoto !== undefined) {
      updateData.passportPhoto = body.passportPhoto || null; // Base64 or null
      userUpdateData.avatarUrl = body.passportPhoto || null;
    }

    if (body.firstName !== undefined) {
      const cleanFirstName = typeof body.firstName === "string" ? body.firstName.trim() : "";
      if (!cleanFirstName) {
        return NextResponse.json({ error: "First name cannot be empty." }, { status: 400 });
      }
      updateData.firstName = cleanFirstName;
    }

    if (body.lastName !== undefined) {
      const cleanLastName = typeof body.lastName === "string" ? body.lastName.trim() : "";
      if (!cleanLastName) {
        return NextResponse.json({ error: "Last name cannot be empty." }, { status: 400 });
      }
      updateData.lastName = cleanLastName;
    }

    if (body.otherName !== undefined) {
      updateData.otherName =
        typeof body.otherName === "string" && body.otherName.trim()
          ? body.otherName.trim()
          : null;
    }

    if (body.section !== undefined) {
      if (body.section !== Section.PRIMARY && body.section !== Section.SECONDARY) {
        return NextResponse.json(
          { error: "Section must be either PRIMARY or SECONDARY." },
          { status: 400 }
        );
      }
      updateData.section = body.section as Section;
    }

    if (body.classLevel !== undefined) {
      const cleanClassLevel = typeof body.classLevel === "string" ? body.classLevel.trim() : "";
      if (!cleanClassLevel) {
        return NextResponse.json({ error: "Class level cannot be empty." }, { status: 400 });
      }
      updateData.classLevel = cleanClassLevel;
    }

    if (body.arm !== undefined) {
      const cleanArm = typeof body.arm === "string" ? body.arm.trim() : "";
      if (!cleanArm) {
        return NextResponse.json({ error: "Class arm cannot be empty." }, { status: 400 });
      }
      updateData.arm = cleanArm;
    }

    if (body.gender !== undefined) {
      if (body.gender !== Gender.MALE && body.gender !== Gender.FEMALE) {
        return NextResponse.json(
          { error: "Gender must be either MALE or FEMALE." },
          { status: 400 }
        );
      }
      updateData.gender = body.gender as Gender;
    }

    if (body.dateOfBirth !== undefined) {
      if (!body.dateOfBirth) {
        updateData.dateOfBirth = null;
      } else {
        const parsedDob = new Date(body.dateOfBirth);
        if (isNaN(parsedDob.getTime())) {
          return NextResponse.json({ error: "Invalid date of birth provided." }, { status: 400 });
        }
        updateData.dateOfBirth = parsedDob;
      }
    }

    if (body.bloodGroup !== undefined) {
      updateData.bloodGroup =
        typeof body.bloodGroup === "string" && body.bloodGroup.trim()
          ? body.bloodGroup.trim()
          : null;
    }

    if (body.address !== undefined) {
      updateData.address =
        typeof body.address === "string" && body.address.trim()
          ? body.address.trim()
          : null;
    }

    if (body.guardianName !== undefined) {
      const cleanGuardianName = typeof body.guardianName === "string" ? body.guardianName.trim() : "";
      if (!cleanGuardianName) {
        return NextResponse.json({ error: "Guardian name cannot be empty." }, { status: 400 });
      }
      updateData.guardianName = cleanGuardianName;
    }

    if (body.guardianPhone !== undefined) {
      const cleanGuardianPhone = typeof body.guardianPhone === "string" ? body.guardianPhone.trim() : "";
      if (!cleanGuardianPhone) {
        return NextResponse.json({ error: "Guardian phone number cannot be empty." }, { status: 400 });
      }
      updateData.guardianPhone = cleanGuardianPhone;
      userUpdateData.phone = cleanGuardianPhone;
    }

    if (body.guardianEmail !== undefined) {
      const cleanGuardianEmail = typeof body.guardianEmail === "string" ? body.guardianEmail.trim() : "";
      if (cleanGuardianEmail && !EMAIL_REGEX.test(cleanGuardianEmail)) {
        return NextResponse.json(
          { error: "Please enter a valid guardian email address." },
          { status: 400 }
        );
      }
      updateData.guardianEmail = cleanGuardianEmail || null;
    }

    if (body.guardianAddress !== undefined) {
      updateData.guardianAddress =
        typeof body.guardianAddress === "string" && body.guardianAddress.trim()
          ? body.guardianAddress.trim()
          : null;
    }

    if (body.status !== undefined) {
      if (!Object.values(StudentStatus).includes(body.status as StudentStatus)) {
        return NextResponse.json({ error: "Invalid student status." }, { status: 400 });
      }
      updateData.status = body.status as StudentStatus;
    }

    if (body.resultsApproved !== undefined) {
      updateData.resultsApproved = Boolean(body.resultsApproved);
      if (body.resultsApproved) {
        updateData.resultsApprovedBy = body.approvedBy || `${authUser.name} (${authUser.role})`;
        updateData.resultsApprovedAt = new Date();
      } else {
        updateData.resultsApprovedBy = null;
        updateData.resultsApprovedAt = null;
      }
    }

    // 4. Sync linked User account fields (name, email, optional password reset)
    if (existing.userId) {
      if (
        body.firstName !== undefined ||
        body.lastName !== undefined ||
        body.otherName !== undefined
      ) {
        const nextFirstName = updateData.firstName ?? existing.firstName;
        const nextOtherName =
          body.otherName !== undefined ? updateData.otherName : existing.otherName;
        const nextLastName = updateData.lastName ?? existing.lastName;
        userUpdateData.name = [nextFirstName, nextOtherName, nextLastName]
          .filter(Boolean)
          .join(" ");
      }

      if (body.email !== undefined) {
        const cleanEmail = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
        if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
          return NextResponse.json(
            { error: "Please enter a valid student portal email address." },
            { status: 400 }
          );
        }

        if (cleanEmail !== (existing.user?.email || "").toLowerCase()) {
          const emailConflict = await prisma.user.findFirst({
            where: {
              email: { equals: cleanEmail, mode: "insensitive" },
              id: { not: existing.userId },
            },
          });
          if (emailConflict) {
            return NextResponse.json(
              {
                error: `An account with email "${cleanEmail}" already exists. Please use a different email address.`,
              },
              { status: 409 }
            );
          }
          userUpdateData.email = cleanEmail;
        }
      }

      if (typeof body.password === "string" && body.password.trim().length > 0) {
        const cleanPassword = body.password.trim();
        if (cleanPassword.length < 6) {
          return NextResponse.json(
            { error: "Student portal password must be at least 6 characters." },
            { status: 400 }
          );
        }
        userUpdateData.passwordHash = await bcrypt.hash(cleanPassword, 10);
      }
    }

    // 5. Commit Student + linked User updates atomically
    const updatedStudent = await prisma.$transaction(
      async (tx) => {
        if (existing.userId && Object.keys(userUpdateData).length > 0) {
          await tx.user.update({
            where: { id: existing.userId },
            data: userUpdateData,
          });
        }

        return tx.student.update({
          where: { id: existing.id },
          data: updateData,
          include: {
            user: {
              select: { id: true, email: true, name: true, phone: true },
            },
          },
        });
      },
      { maxWait: 15000, timeout: 25000 }
    );

    return NextResponse.json({
      success: true,
      student: updatedStudent,
      message: "Student profile updated successfully in Neon DB.",
    });
  } catch (error: any) {
    console.error("Error updating student:", error);

    const message = error.message || "Failed to update student in Neon DB.";
    if (error.code === "P2002" || message.includes("Unique constraint failed")) {
      const target = (error.meta?.target as string[]) || [];
      if (target.includes("email") || message.includes("email")) {
        return NextResponse.json(
          { error: "This email address is already in use by another account." },
          { status: 409 }
        );
      }
    }

    return NextResponse.json({ error: message }, { status: 500 });
  }
}
