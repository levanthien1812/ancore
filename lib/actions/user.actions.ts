"use server";

import { signIn, signOut } from "@/auth";
import {
  onboardingFormSchema,
  signInFormSchema,
  signUpFormSchema,
  forgotPasswordFormSchema,
  userSettingsSchema,
  resetPasswordFormSchema,
  verifyEmailFormSchema,
  userProfileSchema,
} from "../validators/user.validators";
import { prisma } from "@/db/prisma";
import { compare, hashSync } from "bcrypt-ts-edge";
import { revalidatePath } from "next/cache";
import { UserLevel, UserSettings } from "@prisma/client";
import { authenticationAction, catchAsyncAuthAction } from "./_helpers";
import { redirect } from "next/navigation";
import {
  registerAccount,
  requestPasswordReset,
  resendAccountVerification,
  resetAccountPassword,
  verifyAccountEmail,
} from "@/lib/auth/account";

export const signInWithCredentials = async (
  prevState: unknown,
  formData: FormData,
) =>
  catchAsyncAuthAction(async () => {
    const user = signInFormSchema.parse({
      email: formData.get("email"),
      password: formData.get("password"),
    });

    await signIn("credentials", { ...user, redirectTo: "/" });

    return {
      success: true,
      message: "Sign in successful",
    };
  });

export const signOutUser = async () => {
  await signOut({ redirectTo: "/sign-in" });
};

export const signUpWithCredentials = async (
  prevState: unknown,
  formData: FormData,
) =>
  catchAsyncAuthAction(async () => {
    const input = signUpFormSchema.parse({
      email: formData.get("email"),
      name: formData.get("name"),
      password: formData.get("password"),
      confirmPassword: formData.get("confirm-password"),
    });

    if (!(await registerAccount(input))) {
      return { success: false, message: "User already exists" };
    }
    redirect(`/verify-email?email=${encodeURIComponent(input.email)}`);
  });

export const updateUserOnboarding = async (
  prevState: unknown,
  formData: FormData,
) =>
  authenticationAction(async (userId) => {
    const validatedFields = onboardingFormSchema.safeParse({
      level: formData.get("level"),
      topics: formData.get("topics"),
      dailyGoal: parseInt(formData.get("dailyGoal") as string),
    });

    if (!validatedFields.success) {
      return {
        success: false,
        message: "Validation failed.",
        errors: validatedFields.error.flatten().fieldErrors,
      };
    }

    await prisma.user.update({
      where: { id: userId },
      data: {
        ...validatedFields.data,
        level: validatedFields.data.level as UserLevel,
        onboarded: true,
      },
    });
    revalidatePath("/");
    return { success: true, message: "Welcome!", errors: {} };
  });

export const forgotPassword = async (prevState: unknown, formData: FormData) =>
  catchAsyncAuthAction(async () => {
    const { email } = forgotPasswordFormSchema.parse({ email: formData.get("email") });
    if (!(await requestPasswordReset(email))) {
      return { success: false, message: "User doesn't exist!" };
    }
    return {
      success: true,
      message: "If an account with that email exists, we've sent you a password reset link.",
    };
  });

export const resendVerificationEmail = async (formData: FormData) =>
  catchAsyncAuthAction(async () => {
    const { email } = forgotPasswordFormSchema.parse({ email: formData.get("email") });
    if (!(await resendAccountVerification(email))) {
      return { success: false, message: "Email verification is unavailable for this account." };
    }
    return { success: true, message: "Verification email sent successfully" };
  });

export const verifyEmail = async (prevState: unknown, formData: FormData) =>
  catchAsyncAuthAction(async () => {
    const { email, token } = verifyEmailFormSchema.parse({
      email: formData.get("email"),
      token: formData.get("token"),
    });
    const result = await verifyAccountEmail(email, token);
    if (result === "limited") {
      return { success: false, message: "Too many attempts. Try again in a few minutes." };
    }
    if (result !== "verified") {
      return { success: false, message: "Invalid or expired verification token" };
    }
    return { success: true, message: "Email verified successfully" };
  });

export const resetPassword = async (prevState: unknown, formData: FormData) =>
  catchAsyncAuthAction(async () => {
    const { password, token } = resetPasswordFormSchema.parse({
      password: formData.get("password"),
      confirmPassword: formData.get("confirmPassword"),
      token: formData.get("token"),
    });
    if (!(await resetAccountPassword(token, password))) {
      return { success: false, message: "Invalid or expired reset token" };
    }
    return {
      success: true,
      message: "Password reset successfully. You can now sign in with your new password.",
    };
  });

export const stopWordOfTheDay = async () =>
  authenticationAction(async (userId) => {
    await prisma.userSettings.update({
      where: { userId: userId },
      data: {
        wordOfTheDayEnabled: false,
      },
    });
    return { success: true, message: "Word of the day stopped." };
  });

export const enableWordOfTheDay = async () =>
  authenticationAction(async (userId) => {
    await prisma.userSettings.update({
      where: { userId: userId },
      data: {
        wordOfTheDayEnabled: true,
      },
    });
    return { success: true, message: "Word of the day enabled." };
  });

export const saveUserSettings = async (
  prevState: unknown,
  formData: FormData,
) =>
  authenticationAction(async (userId) => {
    const validatedFields = userSettingsSchema.safeParse({
      wordsPerReview: parseInt(formData.get("wordsPerReview") as string),
      reviewFrequency: formData.get("reviewFrequency"),
      reviewReminderTime: formData.get("reviewReminderTime"),
      reviewDays: formData.getAll("reviewDays"),
      includeWordLevels: formData.getAll("includeWordLevels"),
      showDetailsForFamiliarWords:
        formData.get("showDetailsForFamiliarWords") === "true",
      autoRepeatForgottenWords:
        formData.get("autoRepeatForgottenWords") === "true",
      questionsPerQuiz: parseInt(formData.get("questionsPerQuiz") as string),
      quizTypes: formData.getAll("quizTypes"),
      quizWordLevels: formData.getAll("quizWordLevels"),
      timeLimitPerQuestion: parseInt(
        formData.get("timeLimitPerQuestion") as string,
      ),
      showResultsMode: formData.get("showResultsMode"),
      allowRetry: formData.get("allowRetry") === "true",
      includeAudioQuestions: formData.get("includeAudioQuestions") === "true",
      includeFirstLetterInHint:
        formData.get("includeFirstLetterInHint") === "true",
      showIpaPronunciation: formData.get("showIpaPronunciation") === "true",
      autoPlayPronunciation: formData.get("autoPlayPronunciation") === "true",
      dailyNewWordsGoal: parseInt(formData.get("dailyNewWordsGoal") as string),
      reviewAlgorithm: formData.get("reviewAlgorithm"),
      forgottenInterval: parseInt(formData.get("forgottenInterval") as string),
      hardInterval: parseInt(formData.get("hardInterval") as string),
      mediumInterval: parseInt(formData.get("mediumInterval") as string),
      goodInterval: parseInt(formData.get("goodInterval") as string),
      easyInterval: parseInt(formData.get("easyInterval") as string),
      dailyReminderEnabled: formData.get("dailyReminderEnabled") === "true",
      notificationTime: formData.get("notificationTime"),
      missedReviewReminderEnabled:
        formData.get("missedReviewReminderEnabled") === "true",
      streakReminderEnabled: formData.get("streakReminderEnabled") === "true",
      wordOfTheDayEnabled: formData.get("wordOfTheDayEnabled") === "true",
      timezone: formData.get("timezone"),
    });

    if (!validatedFields.success) {
      const errors = validatedFields.error.flatten().fieldErrors;
      const errorMessages = Object.values(errors).flat();
      return {
        success: false,
        message: errorMessages[0],
        errors: errors,
      };
    }

    await prisma.userSettings.upsert({
      where: { userId: userId },
      update: validatedFields.data,
      create: {
        userId: userId,
        ...validatedFields.data,
      },
    });
    revalidatePath("/settings"); // Revalidate the settings page to show updated values
    return { success: true, message: "Settings saved successfully." };
  });

export const updateUserSettingsByField = async (
  userId: string,
  field: keyof UserSettings,
  value: UserSettings[keyof UserSettings],
) =>
  authenticationAction(async (userId) => {
    await prisma.userSettings.update({
      where: { userId: userId },
      data: {
        [field]: value,
      },
    });
    revalidatePath("/settings");
  }, null);

export const saveProfile = async (prevState: unknown, formData: FormData) =>
  authenticationAction(async (userId) => {
    const user = await prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      throw new Error("User not found");
    }

    const profile = {
      name: formData.get("name"),
      image: formData.get("image"),
      email: formData.get("email"),
      level: formData.get("level"),
      topics: formData.get("topics"),
      nativeLanguage: formData.get("nativeLanguage"),
      dailyGoal: parseInt(formData.get("dailyGoal") as string),
      password: formData.get("password"),
      newPassword: formData.get("newPassword"),
      confirmNewPassword: formData.get("confirmNewPassword"),
    };

    const validatedFields = userProfileSchema.safeParse(profile);
    if (!validatedFields.success) {
      const errors = validatedFields.error.flatten().fieldErrors;
      const errorMessages = Object.values(errors).flat();
      return {
        success: false,
        message: errorMessages[0] || "Validation failed.",
        errors: errors,
      };
    }

    const { password, newPassword, confirmNewPassword, ...rest } =
      validatedFields.data;

    if (newPassword) {
      if (!password) {
        return {
          success: false,
          message: "Please enter current password.",
        };
      }
      const isPasswordValid = await checkCurrentPassword(password);
      if (!isPasswordValid) {
        return {
          success: false,
          message: "Invalid current password.",
        };
      }

      if (newPassword !== confirmNewPassword) {
        return {
          success: false,
          message: "Passwords do not match.",
        };
      }
    }

    const isEmailChanged = rest.email !== user.email;

    const save = prisma.user.update({
      where: { id: userId },
      data: {
        ...rest,
        emailVerified: isEmailChanged ? false : user.emailVerified,
        ...(newPassword ? { password: hashSync(newPassword) } : {}),
      },
    });
    if (isEmailChanged || newPassword) {
      await prisma.$transaction([
        save,
        prisma.verifyEmailToken.deleteMany({ where: { userId } }),
        prisma.resetPasswordToken.deleteMany({ where: { userId } }),
        prisma.mobileSession.deleteMany({ where: { userId } }),
      ]);
    } else {
      await save;
    }
    revalidatePath("/profile");
    return { success: true, message: "Profile saved successfully." };
  });

export const getUser = async () =>
  authenticationAction(async (userId) => {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        settings: true,
      },
    });

    if (!user) {
      throw new Error("User not found");
    }
    return user;
  });

export const checkCurrentPassword = async (password: string) =>
  authenticationAction(async (userId) => {
    const user = await prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      throw new Error("User not found");
    }

    const isPasswordValid =
      user.password && (await compare(password, user.password));

    return { isPasswordValid };
  });
