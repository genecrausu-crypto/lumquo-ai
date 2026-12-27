import { getCookie, getRequestHeader, setCookie } from "@tanstack/react-start/server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Access } from "@/lib/access.server";
import {
  UPLOAD_WINDOW_MS,
  uploadAllowance,
  uploadsLeft,
  type UploadKind,
  type UploadStatus,
} from "@/lib/upload-rules";

export const UPLOAD_BUCKET = "chat-uploads";
const DEVICE_COOKIE = "lumquo_device";

export type Fingerprint = { deviceId: string | null; networkHash: string | null };

/** IPv6 devices rotate addresses inside one /64, so the network is the first four groups. */
function networkOf(ip: string) {
  if (!ip.includes(":")) return ip;
  return ip.split(":").slice(0, 4).join(":");
}

async function hashNetwork(ip: string) {
  const secret = process.env["UPLOAD_HASH_SECRET"];
  if (!secret) return null;
  const bytes = new TextEncoder().encode(`${secret}:${networkOf(ip)}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function ipFromHeaders(read: (name: string) => string | null | undefined) {
  const ip =
    read("cf-connecting-ip") ?? read("x-real-ip") ?? read("x-forwarded-for")?.split(",")[0];
  return ip?.trim() || null;
}

export async function fingerprintFromHeaders(
  read: (name: string) => string | null | undefined,
): Promise<Fingerprint> {
  const cookie = read("cookie") ?? "";
  const match = new RegExp(`(?:^|;\\s*)${DEVICE_COOKIE}=([0-9a-f-]{36})`).exec(cookie);
  const ip = ipFromHeaders(read);
  return { deviceId: match?.[1] ?? null, networkHash: ip ? await hashNetwork(ip) : null };
}

/** Inside a server function: reads the device and network, giving new devices an id. */
export async function requestFingerprint(): Promise<Fingerprint> {
  const ip = ipFromHeaders((name) => getRequestHeader(name));
  let deviceId = getCookie(DEVICE_COOKIE) ?? null;
  if (!deviceId || !/^[0-9a-f-]{36}$/.test(deviceId)) {
    deviceId = crypto.randomUUID();
    setCookie(DEVICE_COOKIE, deviceId, {
      httpOnly: true,
      secure: true,
      sameSite: "none",
      maxAge: 60 * 60 * 24 * 400,
      path: "/",
    });
  }
  return { deviceId, networkHash: ip ? await hashNetwork(ip) : null };
}

/**
 * Free uploads of one kind in the current window by this account, this device or this
 * network, so a second account on the same phone or Wi-Fi shares the same allowance.
 */
export async function freeUploadsUsed(userId: string, kind: UploadKind, fingerprint: Fingerprint) {
  const since = new Date(Date.now() - UPLOAD_WINDOW_MS).toISOString();
  const matches = [`user_id.eq.${userId}`];
  if (fingerprint.deviceId) matches.push(`device_id.eq.${fingerprint.deviceId}`);
  if (fingerprint.networkHash) matches.push(`network_hash.eq.${fingerprint.networkHash}`);
  const { count, error } = await supabaseAdmin
    .from("chat_uploads")
    .select("id", { count: "exact", head: true })
    .eq("kind", kind)
    .eq("plan", "standard")
    .gte("created_at", since)
    .or(matches.join(","));
  if (error) throw new Error("Upload allowance could not be checked.");
  return count ?? 0;
}

export async function uploadStatus(
  userId: string,
  access: Access,
  fingerprint: Fingerprint,
): Promise<UploadStatus> {
  const allowance = uploadAllowance(access.plan, access.isOwner);
  if (allowance === null) return { unlimited: true, photosLeft: null, videosLeft: null };
  const [photos, videos] = await Promise.all([
    freeUploadsUsed(userId, "photo", fingerprint),
    freeUploadsUsed(userId, "video", fingerprint),
  ]);
  return {
    unlimited: false,
    photosLeft: uploadsLeft(allowance, photos),
    videosLeft: uploadsLeft(allowance, videos),
  };
}

/** Short-lived links to stored files, on the address browsers and the AI can reach. */
export async function signedUploadUrls(paths: string[], seconds: number) {
  const urls = new Map<string, string>();
  if (!paths.length) return urls;
  const { data } = await supabaseAdmin.storage.from(UPLOAD_BUCKET).createSignedUrls(paths, seconds);
  const publicBase: unknown = import.meta.env["VITE_SUPABASE_URL"];
  for (const item of data ?? []) {
    if (!item.path || !item.signedUrl) continue;
    const url = new URL(item.signedUrl);
    urls.set(
      item.path,
      typeof publicBase === "string" && publicBase
        ? `${publicBase.replace(/\/+$/, "")}${url.pathname}${url.search}`
        : item.signedUrl,
    );
  }
  return urls;
}
