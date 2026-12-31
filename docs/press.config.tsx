import { defineDocs } from "fumadocs-mdx/macro";
import { createPress, type HeadTag } from "fumapress";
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

const REPO_URL = "https://github.com/LakhindarPal/expo-track-player";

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
    head({ page }) {
      if (!page) {
        return [
          {
            tag: "link",
            attrs: { rel: "icon", type: "image/svg+xml", href: this.withBase("/favicon.svg") },
          },
          { tag: "meta", attrs: { name: "theme-color", content: "#09090b" } },
          { tag: "meta", attrs: { name: "robots", content: "index, follow" } },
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
        ];
      }

      const isHome = page.url === "/";
      const isApiIndex = page.url === "/api";
      const title = isHome
        ? "expo-track-player — Audio Player for Expo (iOS, Android & Web)"
        : isApiIndex
          ? "API Reference | expo-track-player"
          : `${page.data.title} | expo-track-player`;
      const description = page.data.description;
      const pageUrl = this.absoluteUrl(page.url);
      const ogImageUrl = this.absoluteUrl(page.url === "/" ? "/index.webp" : `${page.url}.webp`);

      const tags: HeadTag[] = [
        { tag: "title", children: title },
        { tag: "meta", attrs: { property: "og:title", content: title } },
        { tag: "meta", attrs: { property: "og:type", content: isHome ? "website" : "article" } },
        { tag: "meta", attrs: { name: "twitter:title", content: title } },
        { tag: "meta", attrs: { name: "twitter:image", content: ogImageUrl } },
      ];

      if (description) {
        tags.push({ tag: "meta", attrs: { name: "twitter:description", content: description } });
      }

      if (isHome) {
        tags.push({
          tag: "meta",
          attrs: {
            name: "keywords",
            content:
              "expo-track-player, expo audio player, react native audio, media3 exoplayer, avqueueplayer, carplay, android auto, background audio, sleep timer, icy metadata",
          },
        });
      }

      const structuredData = isHome
        ? {
            "@context": "https://schema.org",
            "@type": "SoftwareSourceCode",
            name: "expo-track-player",
            description,
            url: pageUrl,
            codeRepository: REPO_URL,
            programmingLanguage: ["TypeScript", "Kotlin", "Swift"],
            runtimePlatform: "Expo (Android, iOS, Web)",
            license: "https://opensource.org/licenses/MIT",
            author: {
              "@type": "Person",
              name: "Lakhindar Pal",
              url: "https://github.com/LakhindarPal",
            },
          }
        : {
            "@context": "https://schema.org",
            "@type": "TechArticle",
            headline: page.data.title,
            description,
            url: pageUrl,
            isPartOf: {
              "@type": "WebSite",
              name: "expo-track-player",
              url: this.absoluteUrl("/"),
            },
          };

      tags.push({
        tag: "script",
        attrs: { type: "application/ld+json" },
        children: JSON.stringify(structuredData),
      });

      return tags;
    },
  });
