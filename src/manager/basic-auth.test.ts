import { describe, expect, it } from "vitest";
import { checkBasicAuth } from "./basic-auth";

const header = (user: string, password: string) =>
  `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`;

describe("checkBasicAuth", () => {
  it("пускает с верным паролем и любым именем", () => {
    expect(checkBasicAuth(header("manager", "s3cret"), "s3cret")).toBe("ok");
    expect(checkBasicAuth(header("", "s3cret"), "s3cret")).toBe("ok");
  });

  it("пароль с двоеточием и кириллицей тоже работает", () => {
    expect(checkBasicAuth(header("m", "па:роль"), "па:роль")).toBe("ok");
  });

  it("не пускает без заголовка, с неверным паролем и с другой схемой", () => {
    expect(checkBasicAuth(null, "s3cret")).toBe("unauthorized");
    expect(checkBasicAuth(header("manager", "wrong"), "s3cret")).toBe(
      "unauthorized",
    );
    expect(checkBasicAuth("Bearer s3cret", "s3cret")).toBe("unauthorized");
    expect(checkBasicAuth("Basic !!!", "s3cret")).toBe("unauthorized");
  });

  it("без MANAGER_PASSWORD страница закрыта", () => {
    expect(checkBasicAuth(header("manager", ""), undefined)).toBe(
      "not-configured",
    );
    expect(checkBasicAuth(header("manager", ""), "")).toBe("not-configured");
  });
});
