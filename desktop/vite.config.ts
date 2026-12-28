import { defineConfig } from "vite";
import preact from "@preact/preset-vite";
import reylo from "reylo/vite";

export default defineConfig({
  plugins: [preact(), reylo({ project: ".." })],
  clearScreen: false,
  server: {
    port: 5173,
    strictPort: true,
    fs: { allow: [".."] },
  },
  build: {
    target: "es2023",
  },
  resolve: {
    dedupe: ["preact"],
  },
});
