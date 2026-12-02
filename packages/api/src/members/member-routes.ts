import type {
  MemberProfile,
  Members,
} from "@pstephenwille/poker-timer-contracts";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { Database } from "../db/database.ts";
import { HOME_GROUP_ID } from "../db/home-group.ts";
import { users } from "../db/schema.ts";
import { ApiError } from "../http/api-error.ts";
import { validate } from "../http/validate.ts";
import type { SessionEnv } from "../sessions/require-session.ts";
import { summarizeParticipations } from "../stats/member-stats.ts";
import { loadMemberParticipations } from "../stats/participation-store.ts";
import type { AvatarUrls } from "../users/avatar-urls.ts";
import {
  byDisplayName,
  memberSummaryColumns,
  toMemberSummary,
  toPublicProfile,
} from "../users/user-profile.ts";

const MemberIdParam = z.object({ id: z.uuid() });

export function memberRoutes(database: Database, avatarUrls: AvatarUrls) {
  return new Hono<SessionEnv>()
    .get("/", async (c) => {
      const rows = await database
        .select(memberSummaryColumns)
        .from(users)
        .where(eq(users.groupId, HOME_GROUP_ID));
      const avatars = await avatarUrls.forRows(rows);
      const members: Members = rows
        .map((row) => toMemberSummary(row, avatars.get(row.id) ?? null))
        .sort(byDisplayName);
      return c.json(members);
    })
    .get("/:id", validate("param", MemberIdParam), async (c) => {
      const { id } = c.req.valid("param");
      const member = await loadMemberParticipations(database, id);
      if (!member) {
        throw new ApiError(404, "member_not_found", `No member with id ${id}`);
      }
      const { tournamentsPlayed, wins, winRate, totalWinnings, handBreakdown } =
        summarizeParticipations(member.participations);
      const profile: MemberProfile = {
        ...toPublicProfile(
          member.profile,
          await avatarUrls.forRow(member.profile),
        ),
        username: member.profile.username,
        tournamentsPlayed,
        wins,
        winRate,
        totalWinnings,
        handBreakdown,
      };
      return c.json(profile);
    });
}
