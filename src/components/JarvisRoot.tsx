"use client";
import dynamic from "next/dynamic";

const JarvisApp = dynamic(() => import("@/components/JarvisApp"), {
  ssr: false,
  loading: () => <div className="fixed inset-0 bg-black" />,
});

export default function JarvisRoot() {
  return <JarvisApp />;
}
