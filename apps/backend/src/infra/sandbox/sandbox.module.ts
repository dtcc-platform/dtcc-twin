import { Module } from "@nestjs/common";
import { SandboxClient } from "./sandbox.client.js";

@Module({
  providers: [SandboxClient],
  exports: [SandboxClient],
})
export class SandboxModule {}
