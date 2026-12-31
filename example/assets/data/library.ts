import { Track } from "expo-track-player";

const localCarnavalSong = require("../resources/carnaval-484622.m4a");
const localCarnavalArtwork = require("../resources/carnaval-484622.webp");
const localWaterSong = require("../resources/water-445661.mp3");
const localWaterArtwork = require("../resources/water-445661.webp");

export type MediaKind = "Remote" | "Local" | "Live";

export interface LibraryItem {
  kind: MediaKind;
  track: Track;
}

export const LIBRARY: LibraryItem[] = [
  {
    kind: "Remote",
    track: {
      id: "strauss",
      uri: "https://sveltejs.github.io/assets/music/strauss.mp3",
      title: "The Blue Danube Waltz",
      artist: "Johann Strauss",
      duration: 180,
    },
  },
  {
    kind: "Remote",
    track: {
      id: "escape-your-love-412230",
      title: "Escape Your Love",
      artist: "FASSounds",
      artwork: "https://cdn.pixabay.com/audio/2025/09/29/07-04-43-418_200x200.jpg",
      uri: "https://cdn.pixabay.com/audio/2025/09/29/audio_77a36612dd.mp3",
      duration: 138,
    },
  },
  {
    kind: "Remote",
    track: {
      id: "medicine-364031",
      title: "Medicine",
      artist: "Gvidon",
      artwork: "https://cdn.pixabay.com/audio/2025/06/26/05-29-56-305_200x200.png",
      uri: "https://cdn.pixabay.com/audio/2025/06/23/audio_61f7224981.mp3",
      duration: 158,
    },
  },
  {
    kind: "Local",
    track: {
      id: "carnaval-484622",
      title: "Samba Latin Carnaval",
      artist: "Alec_Koff",
      album: "Local Assets",
      uri: localCarnavalSong,
      artwork: localCarnavalArtwork,
    },
  },
  {
    kind: "Local",
    track: {
      id: "water-445661",
      title: "Water | Afro-pop Music",
      artist: "Kontraa",
      album: "Local Assets",
      uri: localWaterSong,
      artwork: localWaterArtwork,
    },
  },
  {
    kind: "Live",
    track: {
      id: "the-mix",
      title: "The Mix (181.fm)",
      artist: "Various Artists",
      album: "Online Radio",
      uri: "https://das-edge36-sa20-181fm-dal03.cdnstream.com/181-themix_128k.mp3",
      artwork: "https://181fm.com/images/station-thumbnails/181-themix_300.webp",
      isLive: true,
      mimeType: "audio/mpeg",
    },
  },
  {
    kind: "Live",
    track: {
      id: "radio-paradise",
      title: "Radio Paradise",
      artist: "Various Artists",
      album: "Online Radio",
      uri: "https://stream-uk1.radioparadise.com/aac-320",
      artwork: "https://radioparadise.com/rpassets/images/logo/rp-logo-flat-white.png",
      isLive: true,
      mimeType: "audio/mpeg",
    },
  },
];

export const ALL_TRACKS: Track[] = LIBRARY.map((item) => item.track);
export const REMOTE_TRACKS: Track[] = LIBRARY.filter((item) => item.kind === "Remote").map(
  (item) => item.track,
);
