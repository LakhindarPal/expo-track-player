import { RepeatMode, type Track } from "../types/options";
import { QueueOrder } from "../web/QueueOrder";

const makeTracks = (...ids: string[]): Track[] => ids.map((id) => ({ id, uri: `${id}.mp3` }));
const expectPermutation = (order: number[], length: number) => {
  expect(order).toHaveLength(length);
  expect([...order].sort((a, b) => a - b)).toEqual(Array.from({ length }, (_, i) => i));
};

describe("QueueOrder Edge Cases", () => {
  test("handles empty queue safely across all operations", () => {
    const q = new QueueOrder();
    expect(q.currentTrack).toBeNull();
    expect(q.isLastInPlaybackOrder()).toBe(false);
    expect(q.getNextIndex(RepeatMode.None)).toBeNull();
    expect(q.getNextIndex(RepeatMode.Queue)).toBeNull();
    expect(q.getPreviousIndex(RepeatMode.None)).toBeNull();
    expect(q.getPreviousIndex(RepeatMode.Queue)).toBeNull();
    expect(q.addTracks([])).toBe(false);
    expect(q.insertTracks(0, [])).toBe(false);
    expect(q.removeTracks(0, 2)).toEqual({ changed: false, removedCurrent: false });
    expect(q.moveTrack(0, 1)).toBe(false);

    q.reshuffle([0, 1]);
    expect(q.isShuffle).toBe(false);
    expect(q.playbackOrder).toEqual([]);

    expect(q.addTracks(makeTracks("first"))).toBe(true);
    expect(q.currentIndex).toBe(0);
    q.currentIndex = -1;
    expect(q.insertTracks(0, makeTracks("zero"))).toBe(true);
    expect(q.currentIndex).toBe(0);

    q.setShuffle(true);
    q.currentIndex = -1;
    q.replaceTracks(0, 1, makeTracks("rep"));
    expect(q.currentIndex).toBe(q.playbackOrder[0]);
  });

  test("setQueue returns add, replace, and clear reasons properly", () => {
    const q = new QueueOrder();
    expect(q.setQueue([])).toBe("clear");
    expect(q.setQueue(makeTracks("a", "b"))).toBe("add");
    expect(q.currentIndex).toBe(0);
    expect(q.setQueue(makeTracks("x"))).toBe("replace");
    expect(q.currentIndex).toBe(0);
    expect(q.setQueue([])).toBe("clear");
    expect(q.currentIndex).toBe(-1);
  });

  test("setQueue while shuffled picks first shuffled item as currentIndex", () => {
    const q = new QueueOrder();
    q.setShuffle(true);
    q.setQueue(makeTracks("a", "b", "c"));
    expectPermutation(q.playbackOrder, 3);
    expect(q.currentIndex).toBe(q.playbackOrder[0]);
  });

  test("setQueue supports explicit startIndex with clamping and shuffle pinning", () => {
    const q = new QueueOrder();
    q.setQueue(makeTracks("a", "b", "c"), 1);
    expect(q.currentIndex).toBe(1);
    expect(q.playbackOrder).toEqual([0, 1, 2]);

    q.setQueue(makeTracks("a", "b", "c"), -5);
    expect(q.currentIndex).toBe(0);

    q.setQueue(makeTracks("a", "b", "c"), 99);
    expect(q.currentIndex).toBe(2);

    q.setShuffle(true);
    q.setQueue(makeTracks("a", "b", "c", "d"), 2);
    expect(q.currentIndex).toBe(2);
    expect(q.playbackOrder[0]).toBe(2);
    expect(new Set(q.playbackOrder)).toEqual(new Set([0, 1, 2, 3]));

    q.setQueue([], 2);
    expect(q.currentIndex).toBe(-1);
    expect(q.playbackOrder).toEqual([]);
  });

  test("insertTracks clamps negative and out-of-bounds indices and shifts currentIndex", () => {
    const q = new QueueOrder();
    q.setQueue(makeTracks("a", "b", "c"));
    q.currentIndex = 1; // "b"

    q.insertTracks(-5, makeTracks("start"));
    expect(q.tracks.map((t) => t.id)).toEqual(["start", "a", "b", "c"]);
    expect(q.currentTrack?.id).toBe("b");
    expect(q.currentIndex).toBe(2);

    q.insertTracks(999, makeTracks("end"));
    expect(q.tracks.map((t) => t.id)).toEqual(["start", "a", "b", "c", "end"]);
    expect(q.currentTrack?.id).toBe("b");
  });

  test("insertTracks while shuffled keeps currentTrack and inserts immediately after cursor", () => {
    const q = new QueueOrder();
    q.setQueue(makeTracks("a", "b", "c"));
    q.reshuffle([2, 0, 1]);
    q.currentIndex = 0; // cursor 1

    q.insertTracks(1, makeTracks("new"));
    expect(q.currentTrack?.id).toBe("a");
    expect(q.currentIndex).toBe(0);
    // "new" is at index 1, inserted right after cursor 1 (which holds index 0)
    expect(q.playbackOrder[q.playbackOrder.indexOf(q.currentIndex) + 1]).toBe(1);
    expectPermutation(q.playbackOrder, 4);
  });

  test("removeTracks covers before-current, mid-current, tail-current, empty range, and full clear", () => {
    const q = new QueueOrder();
    q.setQueue(makeTracks("a", "b", "c", "d"));
    q.currentIndex = 2; // "c"

    // Empty/invalid range
    expect(q.removeTracks(2, 2)).toEqual({ changed: false, removedCurrent: false });
    expect(q.removeTracks(3, 1)).toEqual({ changed: false, removedCurrent: false });

    // Remove before current
    expect(q.removeTracks(0, 1)).toEqual({ changed: true, removedCurrent: false });
    expect(q.currentTrack?.id).toBe("c");
    expect(q.currentIndex).toBe(1);

    // Remove current mid-queue ("c") -> points at next ("d")
    expect(q.removeTracks(1, 2)).toEqual({ changed: true, removedCurrent: true });
    expect(q.currentTrack?.id).toBe("d");

    // Remove current at tail -> clamps to last remaining ("b")
    expect(q.removeTracks(1, 2)).toEqual({ changed: true, removedCurrent: true });
    expect(q.currentTrack?.id).toBe("b");

    // Remove all remaining
    expect(q.removeTracks(0, 10)).toEqual({ changed: true, removedCurrent: true });
    expect(q.tracks).toEqual([]);
    expect(q.currentIndex).toBe(-1);
  });

  test("removeTracks while shuffled remaps surviving indices without duplicates", () => {
    const q = new QueueOrder();
    q.setQueue(makeTracks("a", "b", "c", "d"));
    q.reshuffle([3, 1, 0, 2]);
    q.currentIndex = 1; // "b"

    const res = q.removeTracks(2, 3); // removes "c" (idx 2)
    expect(res).toEqual({ changed: true, removedCurrent: false });
    expect(q.currentTrack?.id).toBe("b");
    expect(q.playbackOrder).toEqual([2, 1, 0]);
  });

  test("replaceTracks handles shrinking, growing, emptying, and shuffled states", () => {
    const q = new QueueOrder();
    q.setQueue(makeTracks("a", "b", "c"));
    q.currentIndex = 2; // "c"

    // Shrink range so currentIndex clamps
    q.replaceTracks(1, 3, makeTracks("x"));
    expect(q.tracks.map((t) => t.id)).toEqual(["a", "x"]);
    expect(q.currentIndex).toBe(1);

    // Shuffled grow preserves valid entries and appends new indices
    q.reshuffle([1, 0]);
    q.replaceTracks(0, 1, makeTracks("m", "n", "o"));
    expect(q.tracks.map((t) => t.id)).toEqual(["m", "n", "o", "x"]);
    expectPermutation(q.playbackOrder, 4);

    // Empty replacement clears queue
    q.replaceTracks(0, 4, []);
    expect(q.tracks).toEqual([]);
    expect(q.currentIndex).toBe(-1);
    expect(q.playbackOrder).toEqual([]);

    // Replacing strictly before currentIndex shifts currentIndex by delta (both linear & shuffled)
    q.setShuffle(false);
    q.setQueue(makeTracks("a", "b", "c"));
    q.currentIndex = 2; // "c"
    const versionBeforeNoOp = q.version;
    expect(q.replaceTracks(1, 1, [])).toEqual({ changed: false, replacedCurrent: false });
    expect(q.version).toBe(versionBeforeNoOp);
    expect(q.replaceTracks(0, 1, makeTracks("x", "y"))).toEqual({
      changed: true,
      replacedCurrent: false,
    });
    expect(q.tracks.map((t) => t.id)).toEqual(["x", "y", "b", "c"]);
    expect(q.currentIndex).toBe(3);
    expect(q.currentTrack?.id).toBe("c");

    // Replacing with fewer items before currentIndex shifts backward
    expect(q.replaceTracks(0, 2, makeTracks("z"))).toEqual({
      changed: true,
      replacedCurrent: false,
    });
    expect(q.currentIndex).toBe(2);
    expect(q.currentTrack?.id).toBe("c");

    // Shuffled replace before currentIndex shifts currentIndex and remaps playbackOrder cleanly
    q.reshuffle([2, 0, 1]); // ["c", "z", "b"]
    expect(q.replaceTracks(0, 1, makeTracks("p", "q"))).toEqual({
      changed: true,
      replacedCurrent: false,
    });
    expect(q.currentIndex).toBe(3);
    expect(q.currentTrack?.id).toBe("c");
    expectPermutation(q.playbackOrder, 4);

    // Replacing active track in linear mode reports replacedCurrent and clamps to safeFrom
    q.setShuffle(false);
    q.setQueue(makeTracks("a", "b", "c"));
    q.currentIndex = 1; // "b"
    expect(q.replaceTracks(1, 3, makeTracks("m"))).toEqual({
      changed: true,
      replacedCurrent: true,
    });
    expect(q.tracks.map((t) => t.id)).toEqual(["a", "m"]);
    expect(q.currentIndex).toBe(1);
    expect(q.currentTrack?.id).toBe("m");

    // Replacing active track while shuffled preserves cursor position and reports replacedCurrent
    q.setQueue(makeTracks("a", "b", "c"));
    q.reshuffle([2, 1, 0]); // ["c", "b", "a"]
    q.currentIndex = 1; // "b" (cursor 1)
    expect(q.replaceTracks(1, 2, makeTracks("x", "y"))).toEqual({
      changed: true,
      replacedCurrent: true,
    });
    expect(q.tracks.map((t) => t.id)).toEqual(["a", "x", "y", "c"]);
    expect(q.playbackOrder).toEqual([3, 1, 2, 0]);
    expect(q.currentIndex).toBe(1);
    expect(q.currentTrack?.id).toBe("x");
  });

  test("moveTrack remaps currentIndex and playbackOrder in both directions", () => {
    const q = new QueueOrder();
    q.setQueue(makeTracks("a", "b", "c", "d"));
    q.reshuffle([2, 0, 3, 1]); // ["c","a","d","b"]
    q.currentIndex = 1; // "b"

    // Move same or negative/out-of-bounds fromIndex returns false; out-of-bounds toIndex clamps
    expect(q.moveTrack(1, 1)).toBe(false);
    expect(q.moveTrack(-1, 2)).toBe(false);
    expect(q.moveTrack(0, 99)).toBe(true);
    expect(q.tracks.map((t) => t.id)).toEqual(["b", "c", "d", "a"]);
    expect(q.moveTrack(3, 0)).toBe(true);
    expect(q.tracks.map((t) => t.id)).toEqual(["a", "b", "c", "d"]);
    expect(q.currentTrack?.id).toBe("b");
    expect(q.playbackOrder.map((i) => q.tracks[i].id)).toEqual(["c", "a", "d", "b"]);

    // Move backward (3 -> 0): "d" moves to front
    expect(q.moveTrack(3, 0)).toBe(true);
    expect(q.tracks.map((t) => t.id)).toEqual(["d", "a", "b", "c"]);
    expect(q.currentTrack?.id).toBe("b");
    expect(q.playbackOrder.map((i) => q.tracks[i].id)).toEqual(["c", "a", "d", "b"]);

    // Move forward (0 -> 2): "d" moves after "b"
    expect(q.moveTrack(0, 2)).toBe(true);
    expect(q.tracks.map((t) => t.id)).toEqual(["a", "b", "d", "c"]);
    expect(q.currentTrack?.id).toBe("b");
    expect(q.playbackOrder.map((i) => q.tracks[i].id)).toEqual(["c", "a", "d", "b"]);
  });

  test("setShuffle pins current track first when enabled and restores canonical order when disabled", () => {
    const q = new QueueOrder();
    q.setQueue(makeTracks("a", "b", "c", "d"));
    q.currentIndex = 2; // "c"

    q.setShuffle(true);
    expect(q.playbackOrder[0]).toBe(2);
    expect(q.currentTrack?.id).toBe("c");
    expectPermutation(q.playbackOrder, 4);

    q.setShuffle(false);
    expect(q.playbackOrder).toEqual([0, 1, 2, 3]);
    expect(q.currentIndex).toBe(2);
  });

  test("reshuffle falls back cleanly on partial, duplicate, negative, or out-of-bounds order", () => {
    const q = new QueueOrder();
    q.setQueue(makeTracks("a", "b", "c"));
    q.currentIndex = 1;

    q.reshuffle([0, 0, 1]); // duplicates
    expectPermutation(q.playbackOrder, 3);
    expect(q.playbackOrder[0]).toBe(1);

    q.reshuffle([0, 1]); // partial
    expectPermutation(q.playbackOrder, 3);
    expect(q.playbackOrder[0]).toBe(1);

    q.reshuffle([-1, -2, -3]); // negative
    expectPermutation(q.playbackOrder, 3);
    expect(q.playbackOrder[0]).toBe(1);

    q.reshuffle([0, 1, 99]); // out-of-bounds
    expectPermutation(q.playbackOrder, 3);
    expect(q.playbackOrder[0]).toBe(1);

    q.reshuffle([2, 0, 1]); // valid explicit order
    expect(q.playbackOrder).toEqual([2, 0, 1]);

    // Rejects wrong-length order even if deduplicated prefix matches track count
    q.reshuffle([0, 1, 2, 0]);
    expectPermutation(q.playbackOrder, 3);
    expect(q.playbackOrder[0]).toBe(1);

    // setShuffle returns boolean indicating whether state actually changed
    expect(q.setShuffle(true)).toBe(false);
    expect(q.setShuffle(false)).toBe(true);
    expect(q.setShuffle(false)).toBe(false);
  });

  test("clear resets queue and increments version; RepeatMode.Track advances on manual next/prev", () => {
    const q = new QueueOrder();
    q.setQueue(makeTracks("a", "b", "c"));
    q.currentIndex = 1;
    expect(q.getNextIndex(RepeatMode.Track)).toBe(2);
    expect(q.getPreviousIndex(RepeatMode.Track)).toBe(0);
    q.currentIndex = 2;
    expect(q.getNextIndex(RepeatMode.Track)).toBeNull();
    q.currentIndex = 0;
    expect(q.getPreviousIndex(RepeatMode.Track)).toBeNull();

    const vBefore = q.version;
    q.clear();
    expect(q.tracks).toEqual([]);
    expect(q.playbackOrder).toEqual([]);
    expect(q.currentIndex).toBe(-1);
    expect(q.version).toBe(vBefore + 1);
  });

  test("navigation helpers respect RepeatMode.Queue vs None/Autoplay and shuffle order", () => {
    const q = new QueueOrder();
    q.setQueue(makeTracks("a", "b", "c"));
    q.reshuffle([2, 0, 1]);

    q.currentIndex = 2; // first in playback order
    expect(q.isLastInPlaybackOrder()).toBe(false);
    expect(q.getPreviousIndex(RepeatMode.None)).toBeNull();
    expect(q.getPreviousIndex(RepeatMode.Queue)).toBe(1);
    expect(q.getNextIndex(RepeatMode.None)).toBe(0);

    q.currentIndex = 1; // last in playback order
    expect(q.isLastInPlaybackOrder()).toBe(true);
    expect(q.getNextIndex(RepeatMode.None)).toBeNull();
    expect(q.getNextIndex(RepeatMode.Autoplay)).toBeNull();
    expect(q.getNextIndex(RepeatMode.Queue)).toBe(2);
    expect(q.getPreviousIndex(RepeatMode.None)).toBe(0);
  });
});
