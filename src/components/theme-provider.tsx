"use client";

import { ThemeProvider as NextThemesProvider } from "next-themes";
import type { ComponentProps } from "react";

// next-themes adds a small script that sets light or dark before the page first paints. It only
// has to run in the page the server sends. When React builds this part again in the browser,
// it cannot run the script and says so in the console ("Encountered a script tag…"), so on the
// browser side the script is marked as data, which React leaves alone. The server copy stays a
// real script; the attribute difference is covered by the suppressHydrationWarning that
// next-themes puts on it.
const scriptProps = typeof window === "undefined" ? undefined : { type: "application/json" };

export function ThemeProvider({
  children,
  ...props
}: ComponentProps<typeof NextThemesProvider>) {
  return <NextThemesProvider scriptProps={scriptProps} {...props}>{children}</NextThemesProvider>;
}
