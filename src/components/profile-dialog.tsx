import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { saveProfile, responseStyleFrom, type Profile, type ResponseStyle } from "@/lib/profiles";

export function ProfileDialog({
  open,
  onOpenChange,
  profile,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  profile: Profile | null;
  onSaved: (profile: Profile) => void;
}) {
  const [displayName, setDisplayName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [responseStyle, setResponseStyle] = useState<ResponseStyle>("balanced");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setDisplayName(profile?.display_name ?? "");
    setAvatarUrl(profile?.avatar_url ?? "");
    setResponseStyle(responseStyleFrom(profile));
    setError(null);
  }, [open, profile]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const saved = await saveProfile({ displayName, avatarUrl, responseStyle });
      onSaved(saved);
      onOpenChange(false);
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : "Your profile could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md sm:rounded-2xl">
        <DialogHeader>
          <DialogTitle className="font-display text-3xl font-normal">
            Your Lumquo profile
          </DialogTitle>
          <DialogDescription>
            Personalize how Lumquo addresses you and answers your questions.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void submit(event)} className="grid gap-5 pt-2">
          <div className="grid gap-2">
            <Label htmlFor="display-name">Display name</Label>
            <Input
              id="display-name"
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              maxLength={80}
              placeholder="How should Lumquo address you?"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="avatar-url">
              Avatar image URL <span className="font-normal text-muted-foreground">(optional)</span>
            </Label>
            <Input
              id="avatar-url"
              type="url"
              value={avatarUrl}
              onChange={(event) => setAvatarUrl(event.target.value)}
              maxLength={1000}
              placeholder="https://…"
            />
          </div>
          <div className="grid gap-2">
            <Label>Default response style</Label>
            <Select
              value={responseStyle}
              onValueChange={(value) => setResponseStyle(value as ResponseStyle)}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="concise">Concise — shorter, direct answers</SelectItem>
                <SelectItem value="balanced">Balanced — clear with useful context</SelectItem>
                <SelectItem value="detailed">Detailed — thorough explanations</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <p className="rounded-xl bg-secondary/60 px-4 py-3 text-xs leading-5 text-muted-foreground">
            Your previous conversations stay saved in your account and are not deleted when you
            change these settings.
          </p>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <Button type="submit" disabled={saving}>
            {saving ? "Saving…" : "Save profile"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
