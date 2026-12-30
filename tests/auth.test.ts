import { describe, expect, it } from "vitest";
import { api, createUser, PASSWORD, signIn } from "./helpers.js";

const cookieFrom = (res: { headers: Record<string, unknown> }) =>
  ([] as string[]).concat((res.headers["set-cookie"] as string[]) ?? []).find((c) => c.startsWith("svk_rt="));

describe("auth", () => {
  it("signs in, sets an httpOnly refresh cookie and returns the profile", async () => {
    await createUser("admin", "boss@sunvika.test");
    const res = await api().post("/api/v1/auth/login").send({ email: "BOSS@sunvika.test", password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.data.accessToken).toBeTruthy();
    expect(res.body.data.user.password).toBeUndefined();
    const cookie = cookieFrom(res)!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    expect(cookie).toMatch(/Path=\/api\/v1\/auth/);

    const me = await api().get("/api/v1/auth/me").set("Authorization", `Bearer ${res.body.data.accessToken}`);
    expect(me.body.data.email).toBe("boss@sunvika.test");
  });

  it("gives the same error for unknown e-mail and wrong password", async () => {
    await createUser("sales", "s@sunvika.test");
    const a = await api().post("/api/v1/auth/login").send({ email: "nobody@sunvika.test", password: PASSWORD });
    const b = await api().post("/api/v1/auth/login").send({ email: "s@sunvika.test", password: "Wrong!pass1" });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.body.error.message).toBe(b.body.error.message);
  });

  it("locks the account after 5 failed attempts", async () => {
    await createUser("sales", "lock@sunvika.test");
    for (let i = 0; i < 5; i++) {
      await api().post("/api/v1/auth/login").send({ email: "lock@sunvika.test", password: "Wrong!pass1" });
    }
    const res = await api().post("/api/v1/auth/login").send({ email: "lock@sunvika.test", password: PASSWORD });
    expect(res.status).toBe(423);
  });

  it("rotates tokens on refresh and revokes them on logout", async () => {
    await createUser("manager", "m@sunvika.test");
    const login = await api().post("/api/v1/auth/login").send({ email: "m@sunvika.test", password: PASSWORD });
    const cookie = cookieFrom(login)!.split(";")[0]!;

    const refreshed = await api().post("/api/v1/auth/refresh").set("Cookie", cookie);
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.data.accessToken).toBeTruthy();

    await api().post("/api/v1/auth/logout").set("Authorization", `Bearer ${refreshed.body.data.accessToken}`);
    const after = await api().post("/api/v1/auth/refresh").set("Cookie", cookie);
    expect(after.status).toBe(401);
  });

  it("rejects requests without or with a forged token", async () => {
    expect((await api().get("/api/v1/leads")).status).toBe(401);
    const forged = await api().get("/api/v1/leads").set("Authorization", "Bearer abc.def.ghi");
    expect(forged.status).toBe(401);
  });

  it("enforces a strong new password", async () => {
    const { auth } = await signIn("sales");
    const weak = await api().patch("/api/v1/auth/password").set(auth).send({ currentPassword: PASSWORD, newPassword: "password" });
    expect(weak.status).toBe(422);
    const ok = await api()
      .patch("/api/v1/auth/password")
      .set(auth)
      .send({ currentPassword: PASSWORD, newPassword: "N3w!Password" });
    expect(ok.status).toBe(200);
  });

  it("applies role-based access control", async () => {
    const { auth } = await signIn("sales");
    const res = await api().post("/api/v1/users").set(auth).send({ name: "New Person", email: "n@sunvika.test", password: PASSWORD });
    expect(res.status).toBe(403);
  });
});
