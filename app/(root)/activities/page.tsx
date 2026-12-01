import ActivitiesClient from "@/components/activities/activities-client";
import { Metadata } from "next";
import { Suspense } from "react";

export const metadata: Metadata = {
  title: "Activities | Ancore",
};

export default function ActivitiesPage() {
  return (
    <Suspense>
      <ActivitiesClient />
    </Suspense>
  );
}
