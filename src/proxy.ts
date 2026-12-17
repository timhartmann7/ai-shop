import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/config/env";
import { BASIC_AUTH_CHALLENGE, checkBasicAuth } from "@/manager/basic-auth";

/** Basic Auth на странице менеджера и её server actions (они отправляются POST на тот же адрес). */
export function proxy(request: NextRequest) {
  const result = checkBasicAuth(
    request.headers.get("authorization"),
    env().MANAGER_PASSWORD,
  );
  if (result === "not-configured") {
    return new NextResponse(
      "Страница менеджера выключена: задайте MANAGER_PASSWORD в .env и перезапустите сервер.",
      { status: 503, headers: { "content-type": "text/plain; charset=utf-8" } },
    );
  }
  if (result === "unauthorized") {
    return new NextResponse("Нужен пароль менеджера.", {
      status: 401,
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "www-authenticate": BASIC_AUTH_CHALLENGE,
      },
    });
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/manager", "/manager/:path*"],
};
