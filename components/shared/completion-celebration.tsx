"use client";

import { useEffect, useState, type ReactNode } from "react";
import Image from "next/image";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowRight, Sparkles } from "lucide-react";
import Congrats from "@/public/images/congrats.png";
import { handlePlayAudio } from "@/lib/utils/handlePlayAudio";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";

export type CelebrationStep = {
  title: string;
  message: string;
  content?: ReactNode;
};

const sparks = [
  [-102, -27], [-73, -58], [-38, -64], [38, -65],
  [76, -55], [105, -21], [-89, 32], [88, 34],
];

export default function CompletionCelebration({
  steps,
  onDone,
  gentle = false,
}: {
  steps: CelebrationStep[];
  onDone: () => void;
  gentle?: boolean;
}) {
  const [stepIndex, setStepIndex] = useState(0);
  const reduceMotion = useReducedMotion();
  const step = steps[stepIndex];
  const isLast = stepIndex === steps.length - 1;

  useEffect(() => {
    const audio = new Audio(gentle ? "/sounds/tada.mp3" : "/sounds/victory-fanfare.mp3");
    handlePlayAudio(audio);
    return () => audio.pause();
  }, [gentle]);

  const advance = () => {
    if (isLast) {
      onDone();
      return;
    }
    handlePlayAudio(new Audio("/sounds/pop.mp3"));
    setStepIndex(stepIndex + 1);
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onDone(); }}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto border-amber-200 bg-linear-to-b from-amber-50 via-white to-violet-50 p-5 text-center motion-reduce:animate-none sm:max-w-md sm:p-7">
        <motion.div
          key={stepIndex}
          initial={reduceMotion ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: reduceMotion ? 0 : 0.24 }}
          className="space-y-3"
          aria-live="polite"
        >
          {stepIndex === 0 && (
            <div aria-hidden="true" className="relative mx-auto grid h-32 w-56 place-items-center">
              {!reduceMotion && sparks.map(([x, y], index) => (
                <motion.span
                  key={index}
                  className={`absolute ${index % 2 ? "text-violet-500" : "text-amber-500"}`}
                  initial={{ x: 0, y: 15, scale: 0, opacity: 1 }}
                  animate={{ x, y, scale: [0, 1, 0.6], opacity: [0, 1, 0] }}
                  transition={{ duration: 0.95, delay: index * 0.035 }}
                >
                  <Sparkles size={18} />
                </motion.span>
              ))}
              <motion.div
                initial={reduceMotion ? false : { scale: 0.7, rotate: -8 }}
                animate={{ scale: 1, rotate: 0 }}
                transition={{ type: "spring", stiffness: 340, damping: 15 }}
              >
                <Image src={Congrats} alt="" width={128} className="h-28 w-auto object-contain" />
              </motion.div>
            </div>
          )}
          <DialogTitle className="text-2xl font-bold text-primary">{step.title}</DialogTitle>
          <DialogDescription>{step.message}</DialogDescription>
          {step.content}
        </motion.div>
        <div aria-hidden="true" className="flex justify-center gap-1.5">
          {steps.map(({ title }, index) => (
            <span key={title} className={`h-1.5 w-5 rounded-full ${index === stepIndex ? "bg-primary" : "bg-primary/15"}`} />
          ))}
        </div>
        <Button onClick={advance}>
          {isLast ? "Continue" : "Next"}
          <ArrowRight size={16} />
        </Button>
      </DialogContent>
    </Dialog>
  );
}
