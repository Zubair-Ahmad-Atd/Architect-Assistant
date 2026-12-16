"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { ApiError, me, type User } from "./api";

/** The logged-in user, or a redirect to /login when there is no valid cookie. */
export function useUser(): User | null {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  useEffect(() => {
    me()
      .then(setUser)
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) router.replace("/login");
      });
  }, [router]);
  return user;
}
