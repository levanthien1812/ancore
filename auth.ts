import CredentialsProvider from "next-auth/providers/credentials";
import NextAuth, { NextAuthConfig } from "next-auth";
import AuthConfig from "./auth.config";
import { checkCredentials } from "./lib/auth/credentials";

export const config = {
  ...AuthConfig,
  providers: [
    CredentialsProvider({
      credentials: {
        email: { type: "email" },
        password: { type: "password" },
      },
      async authorize(credentials) {
        if (!credentials) return null;
        const { email, password } = credentials;
        if (typeof email !== "string" || typeof password !== "string") return null;
        const result = await checkCredentials(email, password);
        if (result.status === "invalid") {
          throw new Error(result.exists ? "Incorrect password" : "Email does not exist");
        }
        if (result.status === "unverified") throw new Error("Please verify your email");
        return result.user;
      },
    }),
  ],
  session: {
    strategy: "jwt" as const,
    maxAge: 30 * 24 * 60 * 60, // 30 dasys
  },
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.level = user.level;
      }

      return token;
    },

    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.id;
        session.user.level = token.level;
      }

      return session;
    },
  },
} satisfies NextAuthConfig;

export const { handlers, auth, signIn, signOut } = NextAuth(config);
