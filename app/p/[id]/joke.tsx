"use client";

import { useSyncExternalStore } from "react";
import NoBio from "../../nobio";

const address = () => location.pathname.split("/")[2] || "_";
export function JokePage(props: { hosted: boolean; fixtures: boolean }) {
  const id = useSyncExternalStore(() => () => {},address,() => "_");
  return <NoBio key={id} focus={id} {...props} />;
}
