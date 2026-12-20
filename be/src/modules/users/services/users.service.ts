import { Inject, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { CreateUserRequest } from '../dtos/requests/create-user.request';
import { ListUsersRequest } from '../dtos/requests/list-users.request';
import { ResetUserPasswordRequest } from '../dtos/requests/reset-user-password.request';
import { UpdateUserRequest } from '../dtos/requests/update-user.request';
import { UpdateMyProfileRequest } from '../dtos/requests/update-my-profile.request';
import { UserEntity, UserRole, UserStatus } from '../entities/user.entity';
import {
  EmptyUserUpdateException,
  GoogleAccountConflictException,
  GoogleAccountEmailMismatchException,
  InvalidDateOfBirthException,
  UserEmailConflictException,
  UserNotFoundException,
  UsernameConflictException,
} from '../exceptions/user.exceptions';
import { PASSWORD_HASHER } from '../interfaces/password-hasher.interface';
import type { PasswordHasher } from '../interfaces/password-hasher.interface';
import { USER_REPOSITORY } from '../interfaces/user.repository.interface';
import type {
  UserPage,
  UserRepository,
  UserSummary,
} from '../interfaces/user.repository.interface';
import { TOURIST_PROFILE_REPOSITORY } from '../interfaces/tourist-profile.repository.interface';
import type { TouristProfileRepository } from '../interfaces/tourist-profile.repository.interface';
import { AuthorizationDeniedException } from '../../authorization/exceptions/authorization.exceptions';

export interface MyProfileData {
  user: UserEntity;
  bio: string | null;
}

@Injectable()
export class UsersService {
  constructor(
    @Inject(USER_REPOSITORY)
    private readonly repository: UserRepository,
    @Inject(PASSWORD_HASHER)
    private readonly passwordHasher: PasswordHasher,
    @Inject(TOURIST_PROFILE_REPOSITORY)
    private readonly touristProfiles: TouristProfileRepository,
  ) {}

  async create(input: CreateUserRequest, role: UserRole.TOURIST | UserRole.HOTEL_OWNER = UserRole.TOURIST): Promise<UserEntity> {
    const username = this.normalizeUsername(input.username);
    const email = this.normalizeEmail(input.email);
    await this.assertIdentityAvailable(username, email, null);
    this.assertDateOfBirth(input.dateOfBirth);

    const passwordHash = await this.passwordHasher.hash(input.password);
    return this.repository.create({
      username,
      email,
      passwordHash,
      googleAccountId: null,
      firstName: this.normalizeNullable(input.firstName),
      lastName: this.normalizeNullable(input.lastName),
      displayName: this.normalizeNullable(input.displayName),
      phoneNumber: this.normalizeNullable(input.phoneNumber),
      dateOfBirth: input.dateOfBirth ?? null,
      gender: input.gender ?? null,
      status: input.status,
      role,
      isEmailVerified: false,
      isTwoFactorEnabled: false,
    });
  }

  findPage(input: ListUsersRequest): Promise<UserPage> {
    return this.repository.findPage({
      page: input.page,
      limit: input.limit,
      search: input.search,
      status: input.status,
      role: input.role,
      gender: input.gender,
      isEmailVerified: input.isEmailVerified,
      sortBy: input.sortBy,
      sortOrder: input.sortOrder,
    });
  }

  async validateCredentials(
    username: string,
    password: string,
  ): Promise<UserEntity | null> {
    const normalized = this.normalizeUsername(username);
    const user = await this.repository.findByUsername(normalized) ??
      (normalized.includes('@') ? await this.repository.findByEmail(normalized) : null);
    if (
      !user?.passwordHash ||
      user.status !== UserStatus.ACTIVE ||
      !(await this.passwordHasher.verify(password, user.passwordHash))
    ) {
      return null;
    }
    return user;
  }

  async findActiveById(id: string): Promise<UserEntity | null> {
    const user = await this.repository.findById(id);
    return user?.status === UserStatus.ACTIVE ? user : null;
  }

  findByEmail(email: string): Promise<UserEntity | null> {
    return this.repository.findByEmail(this.normalizeEmail(email));
  }

  findByGoogleAccountId(googleAccountId: string): Promise<UserEntity | null> {
    return this.repository.findByGoogleAccountId(googleAccountId);
  }

  async createGoogleUser(input: {
    subject: string;
    email: string;
    displayName: string | null;
    firstName: string | null;
    lastName: string | null;
  }): Promise<UserEntity> {
    const email = this.normalizeEmail(input.email);
    const username = `g_${createHash('sha256').update(input.subject).digest('hex').slice(0, 24)}`;
    await this.assertIdentityAvailable(username, email, input.subject);
    return this.repository.create({
      username,
      email,
      passwordHash: null,
      googleAccountId: input.subject,
      firstName: this.normalizeNullable(input.firstName),
      lastName: this.normalizeNullable(input.lastName),
      displayName: this.normalizeNullable(input.displayName),
      phoneNumber: null,
      dateOfBirth: null,
      gender: null,
      status: UserStatus.ACTIVE,
      role: UserRole.TOURIST,
      isEmailVerified: true,
      isTwoFactorEnabled: false,
    });
  }

  async linkGoogleAccount(
    userId: string,
    identity: { subject: string; email: string },
  ): Promise<UserEntity> {
    const user = await this.findById(userId);
    if (this.normalizeEmail(identity.email) !== user.email) {
      throw new GoogleAccountEmailMismatchException();
    }
    const linked = await this.repository.findByGoogleAccountId(identity.subject);
    if (linked && linked.id !== user.id) throw new GoogleAccountConflictException();
    if (user.googleAccountId === identity.subject) return user;
    if (user.googleAccountId) throw new GoogleAccountConflictException();
    user.googleAccountId = identity.subject;
    user.isEmailVerified = true;
    return this.repository.save(user);
  }

  async setTwoFactorEnabled(userId: string, enabled: boolean): Promise<UserEntity> {
    const user = await this.findById(userId);
    user.isTwoFactorEnabled = enabled;
    return this.repository.save(user);
  }

  async findById(id: string): Promise<UserEntity> {
    const user = await this.repository.findById(id);
    if (!user) throw new UserNotFoundException(id);
    return user;
  }

  async findSummariesByIds(ids: string[]): Promise<Map<string, UserSummary>> {
    const uniqueIds = [...new Set(ids)];
    if (!uniqueIds.length) return new Map();
    const summaries = await this.repository.findSummariesByIds(uniqueIds);
    return new Map(summaries.map((summary) => [summary.id, summary]));
  }

  async findMyProfile(id: string): Promise<MyProfileData> {
    const user = await this.findById(id);
    return {
      user,
      bio: user.role === UserRole.TOURIST
        ? await this.touristProfiles.findBioByUserId(user.id)
        : null,
    };
  }

  async assignRole(id: string, role: UserRole): Promise<UserEntity> {
    const user = await this.findById(id);
    if (user.role === role) return user;
    user.role = role;
    return this.repository.save(user);
  }

  async update(id: string, input: UpdateUserRequest): Promise<UserEntity> {
    if (this.isEmptyUpdate(input)) throw new EmptyUserUpdateException();
    const user = await this.findById(id);

    if (input.username !== undefined) {
      const username = this.normalizeUsername(input.username);
      const duplicate = await this.repository.findByUsername(username);
      if (duplicate && duplicate.id !== user.id) {
        throw new UsernameConflictException(username);
      }
      user.username = username;
    }

    if (input.email !== undefined) {
      const email = this.normalizeEmail(input.email);
      const duplicate = await this.repository.findByEmail(email);
      if (duplicate && duplicate.id !== user.id) {
        throw new UserEmailConflictException(email);
      }
      if (email !== user.email) user.isEmailVerified = false;
      user.email = email;
    }

    if (input.dateOfBirth !== undefined) {
      this.assertDateOfBirth(input.dateOfBirth ?? undefined);
      user.dateOfBirth = input.dateOfBirth;
    }
    if (input.firstName !== undefined)
      user.firstName = this.normalizeNullable(input.firstName);
    if (input.lastName !== undefined)
      user.lastName = this.normalizeNullable(input.lastName);
    if (input.displayName !== undefined)
      user.displayName = this.normalizeNullable(input.displayName);
    if (input.phoneNumber !== undefined)
      user.phoneNumber = this.normalizeNullable(input.phoneNumber);
    if (input.gender !== undefined) user.gender = input.gender;
    if (input.status !== undefined) user.status = input.status;
    if (input.role !== undefined) user.role = input.role;

    return this.repository.save(user);
  }

  async updateMyProfile(
    id: string,
    input: UpdateMyProfileRequest,
  ): Promise<MyProfileData> {
    const user = await this.findById(id);
    if (input.bio !== undefined && user.role !== UserRole.TOURIST) {
      throw new AuthorizationDeniedException();
    }
    if (
      input.displayName === undefined &&
      input.phoneNumber === undefined &&
      input.dateOfBirth === undefined &&
      input.gender === undefined &&
      input.bio === undefined
    ) {
      throw new EmptyUserUpdateException();
    }
    if (input.displayName !== undefined)
      user.displayName = this.normalizeNullable(input.displayName);
    if (input.phoneNumber !== undefined)
      user.phoneNumber = this.normalizeNullable(input.phoneNumber);
    if (input.dateOfBirth !== undefined) {
      this.assertDateOfBirth(input.dateOfBirth ?? undefined);
      user.dateOfBirth = input.dateOfBirth;
    }
    if (input.gender !== undefined) user.gender = input.gender;
    const saved = await this.repository.save(user);
    const bio = input.bio === undefined
      ? (saved.role === UserRole.TOURIST
        ? await this.touristProfiles.findBioByUserId(saved.id)
        : null)
      : await this.touristProfiles.saveBio(
        saved.id,
        this.normalizeNullable(input.bio),
      );
    return { user: saved, bio };
  }

  async resetPassword(
    id: string,
    input: ResetUserPasswordRequest,
  ): Promise<void> {
    const user = await this.findById(id);
    user.passwordHash = await this.passwordHasher.hash(input.newPassword);
    await this.repository.save(user);
  }

  verifyEmail(id: string, email: string, role: UserRole): Promise<UserEntity | null> {
    return this.repository.activatePendingAccount(id, this.normalizeEmail(email), role);
  }

  async delete(id: string): Promise<void> {
    const user = await this.findById(id);
    await this.repository.delete(user);
  }

  private async assertIdentityAvailable(
    username: string,
    email: string,
    googleAccountId: string | null,
  ): Promise<void> {
    if (await this.repository.findByUsername(username)) {
      throw new UsernameConflictException(username);
    }
    if (await this.repository.findByEmail(email)) {
      throw new UserEmailConflictException(email);
    }
    if (
      googleAccountId &&
      (await this.repository.findByGoogleAccountId(googleAccountId))
    ) {
      throw new GoogleAccountConflictException();
    }
  }

  private assertDateOfBirth(value?: string): void {
    if (value && value > new Date().toISOString().slice(0, 10)) {
      throw new InvalidDateOfBirthException();
    }
  }

  private isEmptyUpdate(input: UpdateUserRequest): boolean {
    return [
      input.username,
      input.email,
      input.firstName,
      input.lastName,
      input.displayName,
      input.phoneNumber,
      input.dateOfBirth,
      input.gender,
      input.status,
      input.role,
    ].every((value) => value === undefined);
  }

  private normalizeUsername(value: string): string {
    return value.trim().toLowerCase();
  }

  private normalizeEmail(value: string): string {
    return value.trim().toLowerCase();
  }

  private normalizeNullable(value?: string | null): string | null {
    if (value === undefined || value === null) return null;
    return value.trim() || null;
  }
}
