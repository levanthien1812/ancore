"use client";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import TalkHistory from "@/components/talk/talk-history";
import TalkInterface from "@/components/talk/talk-interface";
import { Message } from "@/lib/type";

const TalkTabs = ({
  initialTab,
  historySessionId,
}: {
  initialTab: string;
  historySessionId?: string;
}) => {
  const [activeTab, setActiveTab] = useState(initialTab);
  const [selectedMessages, setSelectedMessages] = useState<Message[] | null>(
    null,
  );
  const [activeSessionId, setActiveSessionId] = useState<string | undefined>();
  const [sessionKey, setSessionKey] = useState(0);

  const handleContinueSession = (sessionId: string, messages: Message[]) => {
    setSelectedMessages(messages);
    setActiveSessionId(sessionId);
    setSessionKey((prev) => prev + 1); // Force TalkInterface to re-mount with new messages
    setActiveTab("chat");
  };

  const handleNewSession = () => {
    setSelectedMessages(null);
    setActiveSessionId(undefined);
    setSessionKey((prev) => prev + 1); // Force re-mount to get a fresh greeting
  };

  return (
    <div className="w-full max-w-[560px] mx-auto py-2 px-2 sm:px-4 md:px-0 h-full">
      <Tabs
        value={activeTab}
        onValueChange={setActiveTab}
        className="h-full flex flex-col gap-4"
      >
        <TabsList className="mx-auto">
          <TabsTrigger value="chat" className="text-sm">
            Tutor Chat
          </TabsTrigger>
          <TabsTrigger value="history" className="text-sm">
            Talk History
          </TabsTrigger>
        </TabsList>

        <TabsContent
          value="chat"
          className="flex-1 flex flex-col gap-4 min-h-0"
        >
          <TalkInterface
            key={sessionKey}
            initialMessages={selectedMessages || undefined}
            sessionId={activeSessionId}
            onNewSession={handleNewSession}
          />
        </TabsContent>

        <TabsContent value="history" className="flex-1 overflow-hidden">
          <TalkHistory
            sessionId={historySessionId}
            onContinue={handleContinueSession}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
};

const TalkPageContent = () => {
  const searchParams = useSearchParams();
  const initialTab = searchParams.get("tab") === "history" ? "history" : "chat";
  const historySessionId = searchParams.get("sessionId") || undefined;
  return (
    <TalkTabs
      key={`${initialTab}:${historySessionId ?? ""}`}
      initialTab={initialTab}
      historySessionId={historySessionId}
    />
  );
};

const TalkPage = () => (
  <Suspense>
    <TalkPageContent />
  </Suspense>
);

export default TalkPage;
