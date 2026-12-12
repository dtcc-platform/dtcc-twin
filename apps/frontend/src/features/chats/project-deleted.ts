import type { Chat } from "@repo/contracts";

/**
 * A chat keeps its project's name when the project is deleted and loses the link to it. A chat started with no
 * project has neither. A chat whose project is gone can be read and not asked in.
 */
export function projectDeleted(chat: Chat): boolean {
  return chat.projectId === null && chat.projectName !== null;
}
