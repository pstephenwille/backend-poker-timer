import type { AvatarStatus } from "@pstephenwille/poker-timer-contracts";
import type { MediaStore } from "../media/media-store.ts";
import type { ProfileRow } from "./user-profile.ts";

export interface OwnAvatar {
  avatarUrl: string | null;
  avatarStatus: AvatarStatus;
}

function displayedUrl(
  row: ProfileRow,
  signedByMediaId: Map<string, string>,
): string | null {
  const uploadedUrl =
    row.avatarMediaId && signedByMediaId.get(row.avatarMediaId);
  return uploadedUrl || row.googleAvatarUrl;
}

/**
 * An uploaded avatar is shown once it is processed; until then, or without one,
 * the Google avatar stands in, so no response ever points at an unprocessed original.
 */
export function createAvatarUrls(mediaStore: MediaStore) {
  async function readyUrlsByMediaId(
    mediaIds: string[],
  ): Promise<Map<string, string>> {
    const signedByMediaId = new Map<string, string>();
    for (const mediaRow of await mediaStore.findMany(mediaIds)) {
      const photo = await mediaStore.toPhoto(mediaRow);
      if (photo.status === "ready") {
        signedByMediaId.set(mediaRow.id, photo.url);
      }
    }
    return signedByMediaId;
  }

  async function forRows(
    rows: ProfileRow[],
  ): Promise<Map<string, string | null>> {
    const mediaIds = rows
      .map((row) => row.avatarMediaId)
      .filter((id): id is string => id !== null);
    const signedByMediaId = await readyUrlsByMediaId(mediaIds);
    return new Map(
      rows.map((row) => [row.id, displayedUrl(row, signedByMediaId)]),
    );
  }

  async function forRow(row: ProfileRow): Promise<string | null> {
    return (await forRows([row])).get(row.id) ?? null;
  }

  async function forOwner(row: ProfileRow): Promise<OwnAvatar> {
    if (row.avatarMediaId === null) {
      return { avatarUrl: row.googleAvatarUrl, avatarStatus: "google" };
    }
    const signedByMediaId = await readyUrlsByMediaId([row.avatarMediaId]);
    const isProcessed = signedByMediaId.has(row.avatarMediaId);
    return {
      avatarUrl: displayedUrl(row, signedByMediaId),
      avatarStatus: isProcessed ? "uploaded" : "processing",
    };
  }

  return { forRows, forRow, forOwner };
}

export type AvatarUrls = ReturnType<typeof createAvatarUrls>;
