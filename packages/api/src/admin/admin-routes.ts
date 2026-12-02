import type { MemberSummary } from "@pstephenwille/poker-timer-contracts";
import { and, eq, type SQL, sql } from "drizzle-orm";
import { Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";
import type { Database } from "../db/database.ts";
import { HOME_GROUP_ID } from "../db/home-group.ts";
import { groups, users } from "../db/schema.ts";
import { ApiError } from "../http/api-error.ts";
import { validate } from "../http/validate.ts";
import type { SessionEnv } from "../sessions/require-session.ts";
import type { SessionStore } from "../sessions/session-store.ts";
import type { AvatarUrls } from "../users/avatar-urls.ts";
import {
  type MemberSummaryRow,
  memberSummaryColumns,
  toMemberSummary,
} from "../users/user-profile.ts";

const UserIdParam = z.object({ id: z.uuid() });

export interface AdminRouteDependencies {
  database: Database;
  sessionStore: SessionStore;
  avatarUrls: AvatarUrls;
}

interface MemberChanges {
  deactivatedAt?: SQL | null;
  isAdmin?: boolean;
}

function adminOnlyError(): ApiError {
  return new ApiError(403, "admin_only", "Only an admin can do this");
}

const requireAdmin: MiddlewareHandler<SessionEnv> = async (context, next) => {
  if (!context.get("session").isAdmin) {
    throw adminOnlyError();
  }
  await next();
};

function isHomeGroupMember(userId: string): SQL | undefined {
  return and(eq(users.id, userId), eq(users.groupId, HOME_GROUP_ID));
}

export function adminRoutes({
  database,
  sessionStore,
  avatarUrls,
}: AdminRouteDependencies) {
  async function toFoundMemberSummary(
    userId: string,
    row: MemberSummaryRow | undefined,
  ): Promise<MemberSummary> {
    if (!row) {
      throw new ApiError(
        404,
        "member_not_found",
        `No member with id ${userId}`,
      );
    }
    return toMemberSummary(row, await avatarUrls.forRow(row));
  }

  async function updateMember(
    userId: string,
    changes: MemberChanges,
  ): Promise<MemberSummary> {
    const [row] = await database
      .update(users)
      .set(changes)
      .where(isHomeGroupMember(userId))
      .returning(memberSummaryColumns);
    return toFoundMemberSummary(userId, row);
  }

  /**
   * The session's Admin flag is read before the handler runs, so two Admins
   * removing each other at once would both pass it and leave no Admin. Locking
   * the group row serializes removals, and the actor's flag is read again under
   * the lock (Decision 63: whoever acts is a remaining Admin).
   */
  async function revokeAdmin(
    actorId: string,
    userId: string,
  ): Promise<MemberSummary> {
    const row = await database.transaction(async (transaction) => {
      await transaction
        .select({ id: groups.id })
        .from(groups)
        .where(eq(groups.id, HOME_GROUP_ID))
        .for("no key update");
      const [actor] = await transaction
        .select({ isAdmin: users.isAdmin })
        .from(users)
        .where(eq(users.id, actorId));
      if (!actor?.isAdmin) {
        throw adminOnlyError();
      }
      const [revoked] = await transaction
        .update(users)
        .set({ isAdmin: false })
        .where(isHomeGroupMember(userId))
        .returning(memberSummaryColumns);
      return revoked;
    });
    return toFoundMemberSummary(userId, row);
  }

  return new Hono<SessionEnv>()
    .use(requireAdmin)
    .post(
      "/users/:id/deactivate",
      validate("param", UserIdParam),
      async (context) => {
        const { id } = context.req.valid("param");
        if (id === context.get("session").userId) {
          throw new ApiError(
            400,
            "cannot_deactivate_self",
            "An admin cannot deactivate their own account",
          );
        }
        const member = await updateMember(id, {
          deactivatedAt: sql`coalesce(${users.deactivatedAt}, now())`,
        });
        await sessionStore.removeAllForUser(id);
        return context.json(member);
      },
    )
    .post(
      "/users/:id/reactivate",
      validate("param", UserIdParam),
      async (context) => {
        const { id } = context.req.valid("param");
        return context.json(await updateMember(id, { deactivatedAt: null }));
      },
    )
    .post(
      "/users/:id/grant-admin",
      validate("param", UserIdParam),
      async (context) => {
        const { id } = context.req.valid("param");
        return context.json(await updateMember(id, { isAdmin: true }));
      },
    )
    .post(
      "/users/:id/revoke-admin",
      validate("param", UserIdParam),
      async (context) => {
        const { id } = context.req.valid("param");
        const actorId = context.get("session").userId;
        if (id === actorId) {
          throw new ApiError(
            400,
            "cannot_remove_own_admin",
            "An admin cannot remove their own admin role",
          );
        }
        return context.json(await revokeAdmin(actorId, id));
      },
    );
}
