import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getEditedPhoto } from "@/lib/photo-edits.functions";
import { deliverFile } from "@/lib/download";

export function EditedPhoto({ messageId, threadId }: { messageId: string; threadId: string }) {
  const getPhoto = useServerFn(getEditedPhoto);
  const [file, setFile] = useState<{ blob: Blob; url: string; name: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    let localUrl: string | undefined;
    setFile(null);
    setError(null);
    void getPhoto({ data: { messageId, threadId } }).then(async (photo) => {
      const response = await fetch(photo.url);
      if (!response.ok) throw new Error("The edited photo could not be loaded.");
      const blob = await response.blob();
      if (!blob.size || !blob.type.startsWith("image/")) throw new Error("The edited photo could not be loaded.");
      if (!active) return;
      localUrl = URL.createObjectURL(blob);
      setFile({ blob, url: localUrl, name: photo.name });
    }).catch(() => { if (active) setError("The edited photo could not be loaded. Try again."); });
    return () => { active = false; if (localUrl) URL.revokeObjectURL(localUrl); };
  }, [messageId, threadId, getPhoto, attempt]);
  return <div className="my-3 w-full max-w-lg space-y-3">
    <div className="grid min-h-48 place-items-center overflow-hidden rounded-2xl border border-border bg-card">
      {file ? <img src={file.url} alt="Edited photo" className="max-h-[32rem] w-full object-contain" />
        : error ? <p role="alert" className="p-4 text-sm text-destructive">{error}</p>
          : <Loader2 aria-label="Loading edited photo" className="size-5 animate-spin text-primary" />}
    </div>
    {error ? <Button variant="outline" onClick={() => setAttempt((value) => value + 1)}>Reload photo</Button>
      : <Button variant="outline" disabled={!file} onClick={() => {
        if (file) void deliverFile(file.blob, file.name).catch(() => setError("The photo could not be downloaded. Try again."));
      }}><Download className="size-4" />Download photo</Button>}
    <p className="text-xs text-muted-foreground">AI-edited image · Check details before using it.</p>
  </div>;
}