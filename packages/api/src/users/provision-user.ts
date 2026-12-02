import { eq, sql } from "drizzle-orm";
import type { IdentityClaims } from "../auth/identity-provider.ts";
import type { Database } from "../db/database.ts";
import { HOME_GROUP_ID } from "../db/home-group.ts";
import { groups, users } from "../db/schema.ts";

export interface ProvisionedUser {
  id: string;
  deactivatedAt: Date | null;
}

/**
 * A single upsert keyed on the identity's subject, so concurrent first sign-ins
 * from two browsers still end with exactly one account, and later sign-ins
 * refresh the Google profile values. The group's row is locked first so two
 * people signing in to an empty group at once can't both become its Admin.
 */
export async function provisionUser(
  database: Database,
  claims: IdentityClaims,
): Promise<ProvisionedUser> {
  const googleProfile = {
    email: claims.email,
    googleName: claims.name,
    googleAvatarUrl: claims.picture,
  };
  const groupHasNoMembers = sql<boolean>`not exists (select 1 from ${users} where ${users.groupId} = ${HOME_GROUP_ID})`;
  const user = await database.transaction(async (transaction) => {
    await transaction
      .select({ id: groups.id })
      .from(groups)
      .where(eq(groups.id, HOME_GROUP_ID))
      .for("no key update");
    const [upserted] = await transaction
      .insert(users)
      .values({
        groupId: HOME_GROUP_ID,
        cognitoSub: claims.subject,
        isAdmin: groupHasNoMembers,
        ...googleProfile,
      })
      .onConflictDoUpdate({ target: users.cognitoSub, set: googleProfile })
      .returning({ id: users.id, deactivatedAt: users.deactivatedAt });
    return upserted;
  });
  if (!user) {
    throw new Error(`Upserting the user for ${claims.subject} returned no row`);
  }
  return user;
}
