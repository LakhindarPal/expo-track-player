import tailwindcss from "@tailwindcss/vite";
import { fumadocsMdx } from "fumadocs-mdx/vite";
import press from "fumapress/vite";
import { defineConfig } from "vite";

export default defineConfig(({ command }) => {
  const basePath =
    process.env.BASE_PATH ||
    (process.env.SITE_URL
      ? `${new URL(process.env.SITE_URL).pathname.replace(/\/+$/, "")}/`
      : command === "build"
        ? "/expo-track-player/"
        : "/");

  return {
    plugins: [press({ basePath }), fumadocsMdx(), tailwindcss()],
  };
});
