import type { Readable } from "node:stream";
import { HttpStatus, StreamableFile, type Logger } from "@nestjs/common";
import type { Response } from "express";

export type FileToSend = { content: Readable; fileName: string; mediaType: string };

/** A file as a handler's response: a read error fails it as a server error, and a cancelled one closes the file. */
export function sendFile(
  { content, fileName, mediaType }: FileToSend,
  response: Response,
  logger: Logger,
): StreamableFile {
  // Nest pipes the file into the response, and stops without closing it when the client goes away.
  response.once("close", () => content.destroy());
  const file = new StreamableFile(content, { type: mediaType, disposition: `attachment; filename="${fileName}"` });
  // In place of Nest's default, which answers 400 with the error's message.
  return file.setErrorHandler((error) => {
    logger.error(`Sending ${fileName} failed: ${error.message}`);
    if (response.headersSent) response.destroy(error);
    else response.status(HttpStatus.INTERNAL_SERVER_ERROR).end();
  });
}
