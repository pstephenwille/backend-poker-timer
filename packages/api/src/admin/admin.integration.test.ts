import {
  ErrorEnvelope,
  Leaderboard,
  MemberSummary,
} from "@pstephenwille/poker-timer-contracts";
import { eq, inArray } from "drizzle-orm";
import { beforeEach, describe, expect, test } from "vitest";
import { sessions, users } from "../db/schema.ts";
import {
  FakeIdentityProvider,
  FIXED_CLAIMS,
} from "../testing/fake-identity-provider.ts";
import { createTestApp, signInTestUser } from "../testing/test-app.ts";
import { useTestDatabase } from "../testing/test-database.ts";

const UNKNOWN_ID = "0b7e3f1a-2c4d-4e6f-8a9b-1c2d3e4f5a6b";

const database = useTestDatabase();
const provider = new FakeIdentityProvider();
const app = createTestApp(database, { identityProvider: provider });

type SignedIn = Awaited<ReturnType<typeof signInTestUser>>;
let admin: SignedIn;
let member: SignedIn;

beforeEach(async () => {
  admin = await signInTestUser(database, "ann", { isAdmin: true });
  member = await signInTestUser(database, "bob");
});

function adminAction(
  action: "deactivate" | "reactivate" | "grant-admin" | "revoke-admin",
  userId: string,
  as: SignedIn = admin,
) {
  return app.request(`/api/admin/users/${userId}/${action}`, {
    method: "POST",
    headers: as.headers,
  });
}

/** Completes a Google sign-in through the fake provider and returns where the browser lands. */
async function signInWithGoogle(): Promise<string> {
  const login = await app.request("/api/auth/login");
  const signinCookie = login.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith("__Secure-signin="))
    ?.split(";")[0];
  const authorizationUrl = new URL(login.headers.get("location") ?? "");
  const callback = await app.request(
    `/api/auth/callback?${provider.approve(authorizationUrl)}`,
    { headers: { cookie: signinCookie ?? "" } },
  );
  return callback.headers.get("location") ?? "";
}

describe("POST /api/admin/users/{id}/deactivate", () => {
  test("a member who is not an admin is refused", async () => {
    const response = await adminAction("deactivate", admin.user.id, member);

    expect(response.status).toBe(403);
    expect(ErrorEnvelope.parse(await response.json()).error.code).toBe(
      "admin_only",
    );
  });

  test("marks the member inactive and ends all their sessions", async () => {
    const response = await adminAction("deactivate", member.user.id);

    expect(response.status).toBe(200);
    expect(MemberSummary.parse(await response.json())).toMatchObject({
      id: member.user.id,
      active: false,
    });
    expect(
      await database
        .select()
        .from(sessions)
        .where(eq(sessions.userId, member.user.id)),
    ).toHaveLength(0);
  });

  test("the deactivated member's next request answers 401", async () => {
    await adminAction("deactivate", member.user.id);

    const response = await app.request("/api/me", { headers: member.headers });

    expect(response.status).toBe(401);
  });

  test("the deactivated member keeps their place on the leaderboard", async () => {
    await adminAction("deactivate", member.user.id);

    const leaderboard = Leaderboard.parse(
      await (await app.request("/api/leaderboard")).json(),
    );

    expect(leaderboard.map((entry) => entry.userId)).toContain(member.user.id);
  });

  test("deactivating twice keeps the original date", async () => {
    await adminAction("deactivate", member.user.id);
    const [first] = await database
      .select({ deactivatedAt: users.deactivatedAt })
      .from(users)
      .where(eq(users.id, member.user.id));

    await adminAction("deactivate", member.user.id);
    const [second] = await database
      .select({ deactivatedAt: users.deactivatedAt })
      .from(users)
      .where(eq(users.id, member.user.id));

    expect(second?.deactivatedAt).toEqual(first?.deactivatedAt);
  });

  test("answers 404 for an unknown member", async () => {
    const response = await adminAction("deactivate", UNKNOWN_ID);

    expect(response.status).toBe(404);
  });

  test("an admin cannot deactivate their own account, and keeps their session", async () => {
    const response = await adminAction("deactivate", admin.user.id);

    expect(response.status).toBe(400);
    expect(ErrorEnvelope.parse(await response.json()).error.code).toBe(
      "cannot_deactivate_self",
    );
    const [stored] = await database
      .select()
      .from(users)
      .where(eq(users.id, admin.user.id));
    expect(stored?.deactivatedAt).toBeNull();
    const me = await app.request("/api/me", { headers: admin.headers });
    expect(me.status).toBe(200);
  });
});

describe("POST /api/admin/users/{id}/reactivate", () => {
  test("a member who is not an admin is refused", async () => {
    const response = await adminAction("reactivate", member.user.id, member);

    expect(response.status).toBe(403);
  });

  test("a reactivated member can sign in again", async () => {
    expect(await signInWithGoogle()).toBe("/");
    const [googleUser] = await database
      .select({ id: users.id })
      .from(users)
      .where(eq(users.cognitoSub, FIXED_CLAIMS.subject));
    const googleUserId = googleUser?.id ?? "";

    await adminAction("deactivate", googleUserId);
    expect(await signInWithGoogle()).toMatch(
      /^\/\?signinError=deactivated&ref=/,
    );

    const response = await adminAction("reactivate", googleUserId);
    expect(MemberSummary.parse(await response.json()).active).toBe(true);
    expect(await signInWithGoogle()).toBe("/");
  });
});

describe("POST /api/admin/users/{id}/grant-admin", () => {
  test("makes the member an Admin, applying to their next request", async () => {
    const third = await signInTestUser(database, "cal");

    const response = await adminAction("grant-admin", member.user.id);

    expect(response.status).toBe(200);
    expect(MemberSummary.parse(await response.json())).toMatchObject({
      id: member.user.id,
      isAdmin: true,
    });
    const actingAsNewAdmin = await adminAction(
      "deactivate",
      third.user.id,
      member,
    );
    expect(actingAsNewAdmin.status).toBe(200);
  });

  test("granting an Admin leaves them an Admin", async () => {
    await adminAction("grant-admin", member.user.id);

    const response = await adminAction("grant-admin", member.user.id);

    expect(response.status).toBe(200);
    expect(MemberSummary.parse(await response.json()).isAdmin).toBe(true);
  });

  test("a member who is not an admin is refused", async () => {
    const response = await adminAction("grant-admin", member.user.id, member);

    expect(response.status).toBe(403);
    expect(ErrorEnvelope.parse(await response.json()).error.code).toBe(
      "admin_only",
    );
  });

  test("answers 404 for an unknown member", async () => {
    const response = await adminAction("grant-admin", UNKNOWN_ID);

    expect(response.status).toBe(404);
    expect(ErrorEnvelope.parse(await response.json()).error.code).toBe(
      "member_not_found",
    );
  });
});

describe("POST /api/admin/users/{id}/revoke-admin", () => {
  test("removes Admin from another Admin, applying to their next request", async () => {
    const third = await signInTestUser(database, "cal");
    await adminAction("grant-admin", member.user.id);

    const response = await adminAction("revoke-admin", member.user.id);

    expect(response.status).toBe(200);
    expect(MemberSummary.parse(await response.json())).toMatchObject({
      id: member.user.id,
      isAdmin: false,
    });
    const actingAsFormerAdmin = await adminAction(
      "deactivate",
      third.user.id,
      member,
    );
    expect(actingAsFormerAdmin.status).toBe(403);
  });

  test("two Admins removing each other at once leave one of them an Admin", async () => {
    const attempts = 20;
    for (let attempt = 0; attempt < attempts; attempt++) {
      await database
        .update(users)
        .set({ isAdmin: true })
        .where(inArray(users.id, [admin.user.id, member.user.id]));

      await Promise.all([
        adminAction("revoke-admin", member.user.id, admin),
        adminAction("revoke-admin", admin.user.id, member),
      ]);

      const remainingAdmins = await database
        .select({ id: users.id })
        .from(users)
        .where(eq(users.isAdmin, true));
      expect(remainingAdmins).toHaveLength(1);
    }
  });

  test("revoking a member who is not an Admin leaves them so", async () => {
    const response = await adminAction("revoke-admin", member.user.id);

    expect(response.status).toBe(200);
    expect(MemberSummary.parse(await response.json()).isAdmin).toBe(false);
  });

  test("an Admin cannot remove their own Admin, and remains an Admin", async () => {
    const response = await adminAction("revoke-admin", admin.user.id);

    expect(response.status).toBe(400);
    expect(ErrorEnvelope.parse(await response.json()).error.code).toBe(
      "cannot_remove_own_admin",
    );
    const stillAdmin = await adminAction("grant-admin", member.user.id);
    expect(stillAdmin.status).toBe(200);
  });

  test("a member who is not an admin is refused", async () => {
    const response = await adminAction("revoke-admin", admin.user.id, member);

    expect(response.status).toBe(403);
    expect(ErrorEnvelope.parse(await response.json()).error.code).toBe(
      "admin_only",
    );
  });

  test("answers 404 for an unknown member", async () => {
    const response = await adminAction("revoke-admin", UNKNOWN_ID);

    expect(response.status).toBe(404);
    expect(ErrorEnvelope.parse(await response.json()).error.code).toBe(
      "member_not_found",
    );
  });
});

describe("the Admin flag", () => {
  test("deactivating and reactivating an Admin leaves them an Admin throughout", async () => {
    await adminAction("grant-admin", member.user.id);

    const deactivated = await adminAction("deactivate", member.user.id);
    expect(MemberSummary.parse(await deactivated.json())).toMatchObject({
      active: false,
      isAdmin: true,
    });

    const reactivated = await adminAction("reactivate", member.user.id);
    expect(MemberSummary.parse(await reactivated.json())).toMatchObject({
      active: true,
      isAdmin: true,
    });
  });

  async function setAdminFlag(userId: string, isAdmin: boolean) {
    await database.update(users).set({ isAdmin }).where(eq(users.id, userId));
  }

  test("granted in the database, it applies to the Member's next request without signing in again", async () => {
    const third = await signInTestUser(database, "cal");
    await setAdminFlag(member.user.id, true);

    const response = await adminAction("deactivate", third.user.id, member);

    expect(response.status).toBe(200);
  });

  test("removed in the database, it stops applying at the Admin's next request", async () => {
    await setAdminFlag(admin.user.id, false);

    const response = await adminAction("deactivate", member.user.id);

    expect(response.status).toBe(403);
  });
});
