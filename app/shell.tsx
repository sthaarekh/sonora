"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Moon,
  Sun,
  LibraryBig,
  ArrowDownToLine,
  Eye,
  EyeOff,
} from "lucide-react";
import { api, Mark } from "./common";
import { Library } from "../lib/types";
import Downloader from "./downloader";
import Collection from "./collection";
import { MotionConfig } from "motion/react";
export default function Shell() {
  const library = usePathname() === "/library";
  const [dark, theme] = useState(false),
    [data, update] = useState<Library>(),
    [show, reveal] = useState(false),
    [error, warn] = useState("");
  useEffect(() => {
    const m = matchMedia("(prefers-color-scheme: dark)");
    const apply = () =>
      theme(localStorage.theme ? localStorage.theme === "dark" : m.matches);
    apply();
    m.addEventListener("change", apply);
    api<Library>("library")
      .then(update)
      .catch(() => {});
    if ("serviceWorker" in navigator)
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    return () => m.removeEventListener("change", apply);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  }, [dark]);
  useEffect(() => {
    if (!data) return;
    const validate = () => {
      if (document.visibilityState === "visible")
        api<Library>("library")
          .then((next) =>
            update((old) => (old && old.version < next.version ? next : old)),
          )
          .catch((e) => {
            if (e.message.startsWith("Unlock")) update(undefined);
          });
    };
    const timer = setInterval(validate, 60000);
    document.addEventListener("visibilitychange", validate);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", validate);
    };
  }, [data]);
  async function change(path: string, body: unknown = {}) {
    try {
      update(await api<Library>(path, body));
    } catch (e) {
      if ((e as Error).message.startsWith("Unlock")) update(undefined);
      throw e;
    }
  }
  return (
    <MotionConfig reducedMotion="user">
      <header>
        <nav>
          <Link href="/" className="brand">
            <Mark />
            Sonora
          </Link>
          <div className="flex gap-3 items-center">
            <button
              aria-label="Toggle theme"
              onClick={() => {
                localStorage.theme = dark ? "light" : "dark";
                theme(!dark);
              }}
            >
              {dark ? <Sun /> : <Moon />}
            </button>
            <Link className="pill" href={library ? "/" : "/library"}>
              {library ? (
                <>
                  <ArrowDownToLine />
                  Downloader
                </>
              ) : (
                <>
                  <LibraryBig />
                  Library
                </>
              )}
            </Link>
          </div>
        </nav>
      </header>
      <div hidden={library}>
        <Downloader
          locked={!data}
          tracks={data?.tracks}
          unlock={() => window.history.pushState(null, "", "/library")}
          save={(id) => change("save/" + id)}
        />
      </div>
      {library && !data && (
        <main className="landing">
          <form
            className="login"
            onSubmit={async (e) => {
              e.preventDefault();
              warn("");
              const f = new FormData(e.currentTarget);
              try {
                await api("login", {
                  password: f.get("password"),
                  remember: f.has("remember"),
                });
                update(await api<Library>("library"));
              } catch (e) {
                warn((e as Error).message);
              }
            }}
          >
            <Mark />
            <h1>Your library</h1>
            <div className="bar">
              <input
                required
                type={show ? "text" : "password"}
                name="password"
                autoComplete="current-password"
                placeholder="Password"
                aria-label="Password"
              />
              <button
                type="button"
                aria-label="Toggle password visibility"
                onClick={() => reveal(!show)}
              >
                {show ? <EyeOff /> : <Eye />}
              </button>
            </div>
            <label className="row">
              <input name="remember" type="checkbox" />
              Remember this device
            </label>
            <button className="primary w-full">Unlock</button>
            <p role="alert">{error}</p>
          </form>
        </main>
      )}
      {data && (
        <Collection
          visible={library}
          data={data}
          change={change}
          lock={() => update(undefined)}
        />
      )}
    </MotionConfig>
  );
}
