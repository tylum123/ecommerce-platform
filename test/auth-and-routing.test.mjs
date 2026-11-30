import { test } from "node:test";
import assert from "node:assert/strict";
import * as authModule from "../src/lib/auth.ts";
import {
  AUTH_UNAVAILABLE_MESSAGE,
  AUTH_COOKIE_NAME,
  isStaffOrAdminRole,
  verifySignedSessionToken,
  serializeSessionCookie,
  serializeClearSessionCookie,
  extractSessionTokenFromCookieHeader,
  readRegisteredLocalUsers,
} from "../src/lib/auth.ts";

test("AUTH_UNAVAILABLE_MESSAGE is exported and maintains backwards compatibility", () => {
  assert.ok(typeof AUTH_UNAVAILABLE_MESSAGE === "string");
  assert.ok(AUTH_UNAVAILABLE_MESSAGE.length > 0);
  assert.match(AUTH_UNAVAILABLE_MESSAGE, /Chức năng đăng nhập, đăng ký/);
});

test("hardcoded demo credentials are removed from production auth module", () => {
  assert.equal("DEMO_AUTH_ACCOUNTS" in authModule, false);
});

test("legacy signed tokens are rejected until a maintained provider is configured", async () => {
  assert.equal(await verifySignedSessionToken("header.payload.signature"), null);
  assert.equal(await verifySignedSessionToken(""), null);
});

test("Cookie serialization and extraction operates properly", () => {
  const sampleToken = ["eyJhbGciOiJIUzI1NiJ9", "samplePayload", "sampleSig"].join(".");
  const cookieHeader = serializeSessionCookie(sampleToken);
  assert.match(cookieHeader, new RegExp(`${AUTH_COOKIE_NAME}=${sampleToken}`));
  assert.match(cookieHeader, /HttpOnly/i);
  assert.match(cookieHeader, /SameSite=Lax/i);

  const clearCookie = serializeClearSessionCookie();
  assert.match(clearCookie, new RegExp(`${AUTH_COOKIE_NAME}=;`));
  assert.match(clearCookie, /Max-Age=0/i);

  const mockHeader = `other_cookie=xyz; ${AUTH_COOKIE_NAME}=${sampleToken}; theme=dark`;
  const extracted = extractSessionTokenFromCookieHeader(mockHeader);
  assert.equal(extracted, sampleToken);

  assert.equal(extractSessionTokenFromCookieHeader(""), null);
  assert.equal(extractSessionTokenFromCookieHeader(null), null);
});

test("readRegisteredLocalUsers is exported and safe on SSR", () => {
  assert.equal(typeof readRegisteredLocalUsers, "function");
  const result = readRegisteredLocalUsers();
  assert.ok(Array.isArray(result));
});

test("isStaffOrAdminRole accurately distinguishes privileged staff from customers", () => {
  assert.equal(isStaffOrAdminRole("admin"), true);
  assert.equal(isStaffOrAdminRole("store_manager"), true);
  assert.equal(isStaffOrAdminRole("warehouse_staff"), true);
  assert.equal(isStaffOrAdminRole("cs_agent"), true);
  assert.equal(isStaffOrAdminRole("clinic_doctor"), false);
  assert.equal(isStaffOrAdminRole("customer"), false);
  assert.equal(isStaffOrAdminRole(undefined), false);
  assert.equal(isStaffOrAdminRole(null), false);
  assert.equal(isStaffOrAdminRole("hacker"), false);
});
