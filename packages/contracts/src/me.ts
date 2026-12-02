import { z } from "zod";

/**
 * Tells an uploaded avatar from the Google one and shows that processing is under way,
 * which `avatarUrl` alone cannot: signed URLs differ on every response.
 */
export const AvatarStatus = z.enum(["google", "processing", "uploaded"]);
export type AvatarStatus = z.infer<typeof AvatarStatus>;

export const Me = z.strictObject({
  id: z.uuid(),
  email: z.email(),
  isAdmin: z.boolean(),
  username: z.string().nullable(),
  displayName: z.string(),
  avatarUrl: z.url().nullable(),
  avatarStatus: AvatarStatus,
});
export type Me = z.infer<typeof Me>;
