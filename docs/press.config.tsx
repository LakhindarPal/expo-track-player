import { defineDocs } from "fumadocs-mdx/macro";
import { createPress } from "fumapress";
import { linkValidationPlugin } from "fumapress/plugins/link-validation";
import { metaSchema, pageSchema } from "fumapress/schema";

const docs = defineDocs({
  dir: "content",
  docs: {
    schema: pageSchema,
    lastModified: true,
  },
  meta: {
    schema: metaSchema,
  },
});

export default createPress({ docs: docs.toFumadocsSource() })
  .plugins([linkValidationPlugin()])
  .config({
    site: {
      name: "expo-track-player",
      baseUrl: process.env.SITE_URL || "https://lakhindarpal.github.io/expo-track-player",
      git: {
        provider: "github",
        user: "LakhindarPal",
        repo: "expo-track-player",
        branch: "main",
        rootDir: "docs/content",
      },
    },
    ui: {
      layoutProps: {
        links: [
          {
            type: "icon",
            url: "https://www.npmjs.com/package/expo-track-player",
            text: "npm",
            label: "npm",
            external: true,
            icon: (
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor">
                <path d="M1.763 0C.786 0 0 .786 0 1.763v20.474C0 23.214.786 24 1.763 24h20.474c.977 0 1.763-.786 1.763-1.763V1.763C24 .786 23.214 0 22.237 0zM5.13 5.323l13.837.019-.009 13.836h-3.464l.01-10.382h-3.456L12.04 19.17H5.113z" />
              </svg>
            ),
          },
        ],
      },
    },
    head: [
      { tag: "link", attrs: { rel: "preconnect", href: "https://fonts.googleapis.com" } },
      {
        tag: "link",
        attrs: { rel: "preconnect", href: "https://fonts.gstatic.com", crossorigin: "" },
      },
      {
        tag: "link",
        attrs: {
          rel: "stylesheet",
          href: "https://fonts.googleapis.com/css2?family=Geist:ital,wght@0,100..900;1,100..900&family=JetBrains+Mono:ital,wght@0,100..800;1,100..800&display=swap",
        },
      },
    ],
  });
