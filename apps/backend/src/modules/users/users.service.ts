import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import type {
  CreateUserBody,
  RegisterBody,
  Tier,
  UpdateUserBody,
  User,
  UserListQuery,
  UserPage,
  UserStatus,
} from "@repo/contracts";
import { hashPassword, verifyPassword, verifyUnknownUser } from "./password.js";
import { UsersRepository } from "./users.repository.js";

/** Other modules reach users through this service, never the repository. */
@Injectable()
export class UsersService {
  constructor(private readonly repository: UsersRepository) {}

  async list({ limit, offset, status }: UserListQuery): Promise<UserPage> {
    const { items, total } = await this.repository.findPage(limit, offset, status);
    return { items, limit, offset, total };
  }

  async get(id: string): Promise<User> {
    const user = await this.repository.findById(id);
    if (!user) throw new NotFoundException(`User ${id} not found`);
    return user;
  }

  // A taken email answers 409 through the unique index.
  async create({ password, ...profile }: CreateUserBody): Promise<User> {
    const passwordHash = await hashPassword(password);
    return this.repository.insert({ ...profile, passwordHash, status: "active" });
  }

  async register({ password, ...profile }: RegisterBody): Promise<User> {
    const passwordHash = await hashPassword(password);
    return this.repository.insert({ ...profile, passwordHash, status: "pending" });
  }

  /** Undefined for a wrong email and a wrong password alike. */
  async verifyCredentials(email: string, password: string): Promise<User | undefined> {
    const credentials = await this.repository.findCredentials(email);
    if (!credentials) {
      await verifyUnknownUser(password);
      return undefined;
    }

    const matches = await verifyPassword(credentials.passwordHash, password);
    if (!matches) return undefined;
    return credentials.user;
  }

  update(id: string, changes: UpdateUserBody): Promise<User> {
    return this.apply(id, changes);
  }

  /** Column only: call it through AccountsService, which also ends the sessions on disable. */
  async setStatus(id: string, status: UserStatus): Promise<User> {
    const user = await this.get(id);
    if (user.status === status) return user;
    return this.apply(id, { status });
  }

  async setTier(id: string, tier: Tier): Promise<User> {
    const user = await this.get(id);
    if (user.tier === tier) return user;
    return this.apply(id, { tier });
  }

  async ensureNotLastActiveAdmin(user: User): Promise<void> {
    if (user.role !== "admin" || user.status !== "active") return;
    if ((await this.repository.countActiveAdmins()) <= 1) {
      throw new ConflictException("The last active admin cannot be disabled or deleted");
    }
  }

  async hasActiveAdmin(): Promise<boolean> {
    return (await this.repository.countActiveAdmins()) > 0;
  }

  /**
   * Creates an active admin when there is none, as a deploy's migrate step does; otherwise changes nothing. Here, not
   * in AccountsService, so that step loads only this module: accounts reaches jobs, the engine and Valkey.
   */
  async ensureAdmin(email: string, password: string): Promise<User | undefined> {
    if (await this.hasActiveAdmin()) return undefined;
    return this.create({ email, name: "Admin", password, role: "admin" });
  }

  /** Row only: call it through AccountsService, which checks who may be deleted. */
  async remove(id: string): Promise<void> {
    // Settings and items go with the user: their foreign keys cascade.
    const deleted = await this.repository.delete(id);
    if (!deleted) throw new NotFoundException(`User ${id} not found`);
  }

  private async apply(id: string, changes: UpdateUserBody & { status?: UserStatus; tier?: Tier }): Promise<User> {
    const user = await this.repository.update(id, changes);
    if (!user) throw new NotFoundException(`User ${id} not found`);
    return user;
  }
}
