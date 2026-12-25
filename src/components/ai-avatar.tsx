import { LumquoMark } from "@/components/lumquo-logo";
import { resolveChatModel, type ChatModelId } from "@/lib/chat-models";
import { cn } from "@/lib/utils";

export function AIAvatar({
  modelId,
  className,
}: {
  modelId: ChatModelId | string;
  className?: string;
}) {
  if (modelId === "lumquo-image") {
    return <LumquoMark className={cn("shrink-0", className)} />;
  }

  const model = resolveChatModel(modelId, "lumquo-1");

  if (model.avatar === "lumquo") {
    return <LumquoMark className={cn("shrink-0", className)} />;
  }

  if (model.avatar === "openai") {
    return (
      <img
        src="https://upload.wikimedia.org/wikipedia/commons/6/66/OpenAI_logo_2025_%28symbol%29.svg"
        alt=""
        aria-hidden="true"
        title="OpenAI GPT model, accessed through Lumquo"
        className={cn("shrink-0 object-contain dark:invert", className)}
        loading="lazy"
        referrerPolicy="no-referrer"
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      title="Muso"
      className={cn("grid shrink-0 place-items-center overflow-hidden rounded-full bg-violet-600 text-white", className)}
    >
      <svg viewBox="0 0 32 32" className="size-[72%]" fill="none">
        <path d="M5 22V10l7 8 4-5 4 5 7-8v12" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="5" cy="8" r="1.5" fill="currentColor" />
        <circle cx="27" cy="8" r="1.5" fill="currentColor" />
      </svg>
    </span>
  );
}
