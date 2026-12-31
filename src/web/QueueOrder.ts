import { RepeatMode, type QueueChangedReason, type Track } from "../types/options";

function clampRange(fromIndex: number, toIndex: number, length: number): [number, number] {
  const rawFrom = Number.isFinite(fromIndex) ? Math.floor(fromIndex) : 0;
  const rawTo = Number.isFinite(toIndex) ? Math.floor(toIndex) : 0;
  const safeFrom = Math.max(0, Math.min(rawFrom, length));
  const safeTo = Math.max(safeFrom, Math.min(rawTo, length));
  return [safeFrom, safeTo];
}

/**
 * Pure queue, playback-order, and shuffle state manager.
 * Keeps `currentIndex` as a canonical index inside `tracks` at all times.
 */
export class QueueOrder {
  tracks: Track[] = [];
  playbackOrder: number[] = [];
  currentIndex = -1;
  isShuffle = false;
  version = 0;

  get currentTrack(): Track | null {
    return this.currentIndex >= 0 ? (this.tracks[this.currentIndex] ?? null) : null;
  }

  isLastInPlaybackOrder(): boolean {
    if (this.playbackOrder.length === 0 || this.currentIndex < 0) {
      return false;
    }
    return this.playbackOrder.indexOf(this.currentIndex) === this.playbackOrder.length - 1;
  }

  getNextIndex(repeatMode: RepeatMode): number | null {
    if (this.playbackOrder.length === 0) {
      return null;
    }
    const orderIdx = this.playbackOrder.indexOf(this.currentIndex);
    if (orderIdx >= 0 && orderIdx + 1 < this.playbackOrder.length) {
      return this.playbackOrder[orderIdx + 1];
    }
    if (repeatMode === RepeatMode.Queue) {
      return this.playbackOrder[0];
    }
    return null;
  }

  getPreviousIndex(repeatMode: RepeatMode): number | null {
    if (this.playbackOrder.length === 0) {
      return null;
    }
    const orderIdx = this.playbackOrder.indexOf(this.currentIndex);
    if (orderIdx > 0) {
      return this.playbackOrder[orderIdx - 1];
    }
    if (repeatMode === RepeatMode.Queue) {
      return this.playbackOrder[this.playbackOrder.length - 1];
    }
    return null;
  }

  setQueue(tracks: Track[], startIndex?: number): QueueChangedReason {
    const reason: QueueChangedReason =
      tracks.length === 0 ? "clear" : this.tracks.length === 0 ? "add" : "replace";
    this.tracks = [...tracks];
    if (tracks.length === 0) {
      this.currentIndex = -1;
      this.playbackOrder = [];
      this.version++;
      return reason;
    }
    if (typeof startIndex === "number" && Number.isFinite(startIndex)) {
      this.currentIndex = Math.max(0, Math.min(Math.floor(startIndex), tracks.length - 1));
      this.rebuildOrder();
    } else {
      this.currentIndex = this.isShuffle ? -1 : 0;
      this.rebuildOrder();
      if (this.isShuffle) {
        this.currentIndex = this.playbackOrder[0];
      }
    }
    this.version++;
    return reason;
  }

  addTracks(tracks: Track[]): boolean {
    if (tracks.length === 0) {
      return false;
    }
    const start = this.tracks.length;
    this.tracks.push(...tracks);
    for (let i = 0; i < tracks.length; i++) {
      this.playbackOrder.push(start + i);
    }
    if (this.currentIndex < 0) {
      this.currentIndex = 0;
    }
    this.version++;
    return true;
  }

  insertTracks(index: number, tracks: Track[]): boolean {
    if (tracks.length === 0) {
      return false;
    }
    const safeIndex = Number.isFinite(index) ? Math.floor(index) : 0;
    const insertAt = Math.max(0, Math.min(safeIndex, this.tracks.length));
    this.tracks.splice(insertAt, 0, ...tracks);

    this.playbackOrder = this.playbackOrder.map((idx) =>
      idx >= insertAt ? idx + tracks.length : idx,
    );
    const inserted = tracks.map((_, i) => insertAt + i);
    if (this.isShuffle) {
      const orderPos = this.playbackOrder.indexOf(this.currentIndex);
      this.playbackOrder.splice(
        orderPos >= 0 ? orderPos + 1 : this.playbackOrder.length,
        0,
        ...inserted,
      );
    } else {
      this.playbackOrder = this.tracks.map((_, i) => i);
    }

    if (this.currentIndex < 0) {
      this.currentIndex = 0;
    } else if (insertAt <= this.currentIndex) {
      this.currentIndex += tracks.length;
    }
    this.version++;
    return true;
  }

  removeTracks(fromIndex: number, toIndex: number): { changed: boolean; removedCurrent: boolean } {
    const [safeFrom, safeTo] = clampRange(fromIndex, toIndex, this.tracks.length);
    const removeCount = safeTo - safeFrom;
    if (removeCount === 0) {
      return { changed: false, removedCurrent: false };
    }

    const prevOrderPos = Math.max(0, this.playbackOrder.indexOf(this.currentIndex));
    const removedCurrent = this.currentIndex >= safeFrom && this.currentIndex < safeTo;

    this.tracks.splice(safeFrom, removeCount);
    this.playbackOrder = this.isShuffle
      ? this.playbackOrder
          .filter((idx) => idx < safeFrom || idx >= safeTo)
          .map((idx) => (idx >= safeTo ? idx - removeCount : idx))
      : this.tracks.map((_, i) => i);

    if (this.tracks.length === 0) {
      this.currentIndex = -1;
    } else if (removedCurrent) {
      this.currentIndex = this.playbackOrder[Math.min(prevOrderPos, this.playbackOrder.length - 1)];
    } else if (this.currentIndex >= safeTo) {
      this.currentIndex -= removeCount;
    }
    this.version++;
    return { changed: true, removedCurrent };
  }

  replaceTracks(
    fromIndex: number,
    toIndex: number,
    tracks: Track[],
  ): { changed: boolean; replacedCurrent: boolean } {
    const [safeFrom, safeTo] = clampRange(fromIndex, toIndex, this.tracks.length);
    const removeCount = safeTo - safeFrom;
    if (removeCount === 0 && tracks.length === 0) {
      return { changed: false, replacedCurrent: false };
    }
    const delta = tracks.length - removeCount;
    const prevOrderPos = Math.max(0, this.playbackOrder.indexOf(this.currentIndex));
    const replacedCurrent = this.currentIndex >= safeFrom && this.currentIndex < safeTo;

    this.tracks.splice(safeFrom, removeCount, ...tracks);

    if (this.tracks.length === 0) {
      this.playbackOrder = [];
      this.currentIndex = -1;
    } else if (!this.isShuffle) {
      this.playbackOrder = this.tracks.map((_, i) => i);
      if (this.currentIndex < 0) {
        this.currentIndex = 0;
      } else if (replacedCurrent) {
        this.currentIndex = Math.max(0, Math.min(safeFrom, this.tracks.length - 1));
      } else if (this.currentIndex >= safeTo) {
        this.currentIndex += delta;
      }
    } else {
      const updatedOrder = this.playbackOrder
        .filter((i) => i < safeFrom || i >= safeTo)
        .map((i) => (i >= safeTo ? i + delta : i));
      const newIndices = tracks.map((_, i) => safeFrom + i);
      if (newIndices.length > 0) {
        const insertCursor = Math.min(
          replacedCurrent ? prevOrderPos : prevOrderPos + 1,
          updatedOrder.length,
        );
        updatedOrder.splice(insertCursor, 0, ...newIndices);
      }
      this.playbackOrder = updatedOrder;

      if (this.currentIndex < 0) {
        this.currentIndex = this.playbackOrder[0];
      } else if (replacedCurrent) {
        this.currentIndex =
          this.playbackOrder[Math.min(prevOrderPos, this.playbackOrder.length - 1)];
      } else if (this.currentIndex >= safeTo) {
        this.currentIndex += delta;
      }
    }
    this.version++;
    return { changed: true, replacedCurrent };
  }

  moveTrack(fromIndex: number, toIndex: number): boolean {
    if (
      !Number.isInteger(fromIndex) ||
      !Number.isInteger(toIndex) ||
      fromIndex < 0 ||
      fromIndex >= this.tracks.length ||
      toIndex < 0 ||
      this.tracks.length === 0
    ) {
      return false;
    }
    const clampedTo = Math.min(toIndex, this.tracks.length - 1);
    if (fromIndex === clampedTo) {
      return false;
    }

    const [item] = this.tracks.splice(fromIndex, 1);
    this.tracks.splice(clampedTo, 0, item);

    const remap = (idx: number): number => {
      if (idx === fromIndex) {
        return clampedTo;
      }
      if (fromIndex < clampedTo && idx > fromIndex && idx <= clampedTo) {
        return idx - 1;
      }
      if (fromIndex > clampedTo && idx >= clampedTo && idx < fromIndex) {
        return idx + 1;
      }
      return idx;
    };

    if (this.currentIndex >= 0) {
      this.currentIndex = remap(this.currentIndex);
    }
    this.playbackOrder = this.isShuffle
      ? this.playbackOrder.map(remap)
      : this.tracks.map((_, i) => i);
    this.version++;
    return true;
  }

  setShuffle(enabled: boolean): boolean {
    const next = Boolean(enabled);
    if (this.isShuffle === next) {
      return false;
    }
    this.isShuffle = next;
    this.rebuildOrder();
    this.version++;
    return true;
  }

  reshuffle(order?: number[]): void {
    if (this.tracks.length === 0) {
      return;
    }
    this.isShuffle = true;

    if (Array.isArray(order) && order.length === this.tracks.length) {
      const seen = new Set<number>();
      let valid = true;
      for (const i of order) {
        if (
          typeof i !== "number" ||
          !Number.isInteger(i) ||
          i < 0 ||
          i >= this.tracks.length ||
          seen.has(i)
        ) {
          valid = false;
          break;
        }
        seen.add(i);
      }
      if (valid) {
        this.playbackOrder = [...order];
        this.version++;
        return;
      }
    }

    this.rebuildOrder();
    this.version++;
  }

  clear(): void {
    this.tracks = [];
    this.playbackOrder = [];
    this.currentIndex = -1;
    this.version++;
  }

  private rebuildOrder(): void {
    let nextOrder = this.tracks.map((_, i) => i);
    if (this.isShuffle) {
      const hasCurrent = this.currentIndex >= 0 && this.currentIndex < this.tracks.length;
      if (hasCurrent) {
        nextOrder = nextOrder.filter((i) => i !== this.currentIndex);
      }
      for (let i = nextOrder.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [nextOrder[i], nextOrder[j]] = [nextOrder[j], nextOrder[i]];
      }
      if (hasCurrent) {
        nextOrder.unshift(this.currentIndex);
      }
    }
    this.playbackOrder = nextOrder;
  }
}
