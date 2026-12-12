import { Injectable, type BeforeApplicationShutdown } from "@nestjs/common";
import type { ChatStreamEvent } from "@repo/contracts";

// A reload within this time still gets the whole answer as events; after it the stored answer takes over.
const keptAfterEndMs = 60_000;

/** One open stream: `onEvent` gets the turn's events, `end` closes it. */
export type Follower = { onEvent: (event: ChatStreamEvent) => void; end: () => void };
type Entry = { events: ChatStreamEvent[]; followers: Set<Follower> };

/**
 * What running turns have produced so far, kept in this process's memory so a stream that connects late can
 * replay it. Only these methods know where it is kept.
 */
@Injectable()
export class TurnStreams implements BeforeApplicationShutdown {
  private readonly entries = new Map<string, Entry>();

  has(turnId: string): boolean {
    return this.entries.has(turnId);
  }

  add(turnId: string, event: ChatStreamEvent): void {
    const entry = this.entry(turnId);
    // What a tool created is told to the streams open now and not kept: a stream that connects later gets the
    // answer again, and must not open the area again over what the user has opened since.
    entry.events.push(event.type === "tool-finished" ? { type: event.type, id: event.id } : event);
    for (const follower of entry.followers) follower.onEvent(event);
    if (event.type === "finished") {
      setTimeout(() => {
        this.drop(turnId);
      }, keptAfterEndMs).unref();
    }
  }

  /**
   * Forgets what the turn's streams were sent so far and tells the open ones to drop it: for a turn that is being
   * run again, and for a step whose text turned out not to be the answer because it went on to call tools.
   */
  startOver(turnId: string): void {
    const entry = this.entries.get(turnId);
    if (!entry || entry.events.length === 0) return;
    entry.events = [];
    for (const follower of entry.followers) follower.onEvent({ type: "start-over" });
  }

  /** Hands the follower every event so far, then each new one. Returns how to stop following. */
  follow(turnId: string, follower: Follower): () => void {
    const entry = this.entry(turnId);
    // A copy: a follower that ends the turn's stream must not disturb the replay.
    for (const event of [...entry.events]) follower.onEvent(event);
    entry.followers.add(follower);
    return () => {
      entry.followers.delete(follower);
    };
  }

  // Nest closes the HTTP server next, and that waits for every open response.
  beforeApplicationShutdown(): void {
    for (const entry of this.entries.values()) {
      for (const follower of entry.followers) follower.end();
    }
  }

  /** For a turn that will produce nothing more without having finished: ends its open streams and forgets it. */
  close(turnId: string): void {
    for (const follower of this.entries.get(turnId)?.followers ?? []) follower.end();
    this.drop(turnId);
  }

  drop(turnId: string): void {
    this.entries.delete(turnId);
  }

  private entry(turnId: string): Entry {
    let entry = this.entries.get(turnId);
    if (!entry) {
      entry = { events: [], followers: new Set() };
      this.entries.set(turnId, entry);
    }
    return entry;
  }
}
