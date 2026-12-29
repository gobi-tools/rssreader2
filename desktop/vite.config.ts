import { defineConfig } from "vite";
import { existsSync, statSync } from "node:fs";
import preact from "@preact/preset-vite";
import reylo from "reylo/vite";

const base = reylo({ project: ".." });

function wrapHandler(handler: any) {
  if (!handler?.handler) return handler;
  return {
    ...handler,
    handler(this: any, ...args: any[]) {
      const ctx = new Proxy(this, {
        get(target, prop, receiver) {
          if (prop === "addWatchFile") {
            return (id: string) => {
              try {
                if (existsSync(id) && statSync(id).isFile()) target.addWatchFile(id);
              } catch {
                // ignore missing/non-file watch targets
              }
            };
          }
          return Reflect.get(target, prop, receiver);
        },
      });
      return handler.handler.apply(ctx, args);
    },
  };
}

const plugin = {
  ...base,
  load: wrapHandler(base.load),
  transform: wrapHandler(base.transform),
};

export default defineConfig({
  plugins: [preact(), plugin],
  clearScreen: false,
  server: {
    port: 5173,
    strictPort: true,
    fs: { allow: [".."] },
  },
  build: {
    target: "es2023",
    cssMinify: "esbuild",
  },
  resolve: {
    dedupe: ["preact"],
  },
});
