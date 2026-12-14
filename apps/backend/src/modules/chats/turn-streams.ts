import { Injectable, type BeforeApplicationShutdown } from "@nestjs/common";
import type { ChatStreamEvent } from "@repo/contracts";
import { defer, map, ReplaySubject, Subject, takeUntil, type Observable } from "rxjs";

// A reload within this time still gets the whole answer as events; after it the stored answer takes over.
const keptAfterEndMs = 60_000;

type Entry = { events: ReplaySubject<ChatStreamEvent>; count: number };

/**
 * What running turns have produced so far, kept in this process's memory so a stream that connects late can
 * replay it. Only these methods know where it is kept.
 */
@Injectable()
export class TurnStreams implements BeforeApplicationShutdown {
  private readonly entries = new Map<string, Entry>();
  private readonly shutdown = new Subject<void>();

  has(turnId: string): boolean {
    return this.entries.has(turnId);
  }

  add(turnId: string, event: ChatStreamEvent): void {
    const entry = this.entry(turnId);
    entry.count += 1;
    entry.events.next(event);
    if (event.type === "finished") {
      entry.events.complete();
      setTimeout(() => {
        this.drop(turnId);
      }, keptAfterEndMs).unref();
    }
  }

  /** Every event so far, then each new one, until the turn finishes. */
  follow(turnId: string): Observable<ChatStreamEvent> {
    const entry = this.entry(turnId);
    return defer(() => {
      const replayed = entry.count;
      return entry.events.pipe(
        // What a tool created is told only as it happens: a stream that connects later gets the answer again,
        // and must not open the area again over what the user has opened since.
        map((event, index) =>
          index < replayed && event.type === "tool-finished" ? { type: event.type, id: event.id } : event,
        ),
        takeUntil(this.shutdown),
      );
    });
  }

  // Nest closes the HTTP server next, and that waits for every open response.
  beforeApplicationShutdown(): void {
    this.shutdown.next();
  }

  /** For a turn that will produce nothing more without having finished: ends its open streams and forgets it. */
  close(turnId: string): void {
    this.entries.get(turnId)?.events.complete();
    this.drop(turnId);
  }

  drop(turnId: string): void {
    this.entries.delete(turnId);
  }

  private entry(turnId: string): Entry {
    let entry = this.entries.get(turnId);
    if (!entry) {
      entry = { events: new ReplaySubject(), count: 0 };
      this.entries.set(turnId, entry);
    }
    return entry;
  }
}
