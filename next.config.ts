import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

// The release is a folder of static files. Route files are for development, and worker/index.ts replaces them.
export default function config(phase: string): NextConfig {
  const development = phase === PHASE_DEVELOPMENT_SERVER;
  return {
    agentRules:false,
    devIndicators:false,
    experimental:{ useTypeScriptCli:false },
    distDir:process.env.NOBIO_DIST_DIR ?? (development ? ".next" : "out"),
    images:{ unoptimized:true },
    ...(development ? {} : { output:"export",pageExtensions:["tsx"] }),
  };
}
