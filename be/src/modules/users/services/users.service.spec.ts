import { UserEntity, UserRole, UserStatus } from '../entities/user.entity';
import {
  EmptyUserUpdateException,
  InvalidDateOfBirthException,
  UsernameConflictException,
} from '../exceptions/user.exceptions';
import { AuthorizationDeniedException } from '../../authorization/exceptions/authorization.exceptions';
import type { PasswordHasher } from '../interfaces/password-hasher.interface';
import type { UserRepository } from '../interfaces/user.repository.interface';
import type { TouristProfileRepository } from '../interfaces/tourist-profile.repository.interface';
import { UsersService } from './users.service';

const user = (overrides: Partial<UserEntity> = {}): UserEntity =>
  Object.assign(new UserEntity(), {
    id: '11111111-1111-4111-8111-111111111111',
    username: 'traveler',
    email: 'traveler@example.com',
    passwordHash: '$2b$12$hashed',
    googleAccountId: null,
    firstName: null,
    lastName: null,
    displayName: null,
    phoneNumber: null,
    dateOfBirth: null,
    gender: null,
    status: UserStatus.ACTIVE,
    role: UserRole.TOURIST,
    isEmailVerified: false,
    createdAt: new Date('2026-11-03T00:00:00.000Z'),
    updatedAt: new Date('2026-11-03T00:00:00.000Z'),
    ...overrides,
  });

describe('UsersService', () => {
  let repository: jest.Mocked<UserRepository>;
  let passwordHasher: jest.Mocked<PasswordHasher>;
  let touristProfiles: jest.Mocked<TouristProfileRepository>;
  let service: UsersService;
  let createUser: jest.MockedFunction<UserRepository['create']>;
  let saveUser: jest.MockedFunction<UserRepository['save']>;
  let hashPassword: jest.MockedFunction<PasswordHasher['hash']>;

  beforeEach(() => {
    createUser = jest.fn();
    saveUser = jest.fn();
    hashPassword = jest.fn();
    repository = {
      findById: jest.fn(),
      findSummariesByIds: jest.fn(),
      findByUsername: jest.fn(),
      findByEmail: jest.fn(),
      findByGoogleAccountId: jest.fn(),
      findPage: jest.fn(),
      create: createUser,
      save: saveUser,
      activatePendingAccount: jest.fn(),
      delete: jest.fn(),
    };
    passwordHasher = { hash: hashPassword, verify: jest.fn() };
    touristProfiles = {
      findBioByUserId: jest.fn().mockResolvedValue(null),
      saveBio: jest.fn(),
    };
    service = new UsersService(repository, passwordHasher, touristProfiles);
  });

  it('normalizes identity and stores only the password hash', async () => {
    const saved = user();
    repository.findByUsername.mockResolvedValue(null);
    repository.findByEmail.mockResolvedValue(null);
    passwordHasher.hash.mockResolvedValue('$2b$12$hashed');
    createUser.mockResolvedValue(saved);

    await expect(
      service.create({
        username: ' Traveler ',
        email: ' Traveler@Example.com ',
        password: 'Password123',
        status: UserStatus.ACTIVE,
      }),
    ).resolves.toBe(saved);
    expect(hashPassword).toHaveBeenCalledWith('Password123');
    expect(createUser).toHaveBeenCalledWith(
      expect.objectContaining({
        username: 'traveler',
        email: 'traveler@example.com',
        passwordHash: '$2b$12$hashed',
        isEmailVerified: false,
        role: UserRole.TOURIST,
      }),
    );
    expect(createUser.mock.calls[0][0]).not.toHaveProperty('password');
  });

  it('rejects a duplicate username', async () => {
    repository.findByUsername.mockResolvedValue(user());

    await expect(
      service.create({
        username: 'traveler',
        email: 'new@example.com',
        password: 'Password123',
        status: UserStatus.ACTIVE,
      }),
    ).rejects.toBeInstanceOf(UsernameConflictException);
    expect(hashPassword).not.toHaveBeenCalled();
  });

  it('validates only active users with a matching password', async () => {
    const existing = user();
    repository.findByUsername.mockResolvedValue(existing);
    passwordHasher.verify.mockResolvedValue(true);

    await expect(
      service.validateCredentials(' Traveler ', 'Password123'),
    ).resolves.toBe(existing);

    existing.status = UserStatus.SUSPENDED;
    await expect(
      service.validateCredentials('traveler', 'Password123'),
    ).resolves.toBeNull();
  });

  it('creates a verified passwordless Google user', async () => {
    repository.findByUsername.mockResolvedValue(null);
    repository.findByEmail.mockResolvedValue(null);
    repository.findByGoogleAccountId.mockResolvedValue(null);
    createUser.mockImplementation(async (value) => user(value));

    const created = await service.createGoogleUser({
      subject: 'google-subject',
      email: ' Traveler@Example.com ',
      displayName: 'Traveler',
      firstName: 'Travel',
      lastName: 'Er',
    });

    expect(created.passwordHash).toBeNull();
    expect(created.googleAccountId).toBe('google-subject');
    expect(created.email).toBe('traveler@example.com');
    expect(created.isEmailVerified).toBe(true);
    expect(created.username).toMatch(/^g_[a-f0-9]{24}$/);
  });

  it('links a matching verified Google identity to the authenticated account', async () => {
    const existing = user({ isEmailVerified: true });
    repository.findById.mockResolvedValue(existing);
    repository.findByGoogleAccountId.mockResolvedValue(null);
    saveUser.mockImplementation(async value => value);

    const linked = await (service as unknown as {
      linkGoogleAccount(userId: string, identity: { subject: string; email: string }): Promise<UserEntity>
    }).linkGoogleAccount(existing.id, {
      subject: 'google-subject', email: 'TRAVELER@example.com',
    });

    expect(linked.googleAccountId).toBe('google-subject');
    expect(saveUser).toHaveBeenCalledWith(existing);
  });

  it('rejects a future date of birth', async () => {
    repository.findByUsername.mockResolvedValue(null);
    repository.findByEmail.mockResolvedValue(null);

    await expect(
      service.create({
        username: 'future-user',
        email: 'future@example.com',
        password: 'Password123',
        dateOfBirth: '2999-01-01',
        status: UserStatus.ACTIVE,
      }),
    ).rejects.toBeInstanceOf(InvalidDateOfBirthException);
  });

  it('clears email verification when email changes', async () => {
    const existing = user({ isEmailVerified: true });
    repository.findById.mockResolvedValue(existing);
    repository.findByEmail.mockResolvedValue(null);
    saveUser.mockImplementation(async (value) => value);

    const updated = await service.update(existing.id, {
      email: 'new@example.com',
    });

    expect(updated.email).toBe('new@example.com');
    expect(updated.isEmailVerified).toBe(false);
  });

  it('rejects an empty update', async () => {
    await expect(service.update(user().id, {})).rejects.toBeInstanceOf(
      EmptyUserUpdateException,
    );
  });

  it('updates the authenticated tourist bio as part of the account profile', async () => {
    const existing = user();
    repository.findById.mockResolvedValue(existing);
    saveUser.mockImplementation(async (value) => value);
    touristProfiles.saveBio.mockResolvedValue(
      'Tôi thích khám phá văn hóa địa phương.',
    );

    const updated = await service.updateMyProfile(existing.id, {
      bio: 'Tôi thích khám phá văn hóa địa phương.',
    } as never);

    expect(updated).toEqual({
      user: existing,
      bio: 'Tôi thích khám phá văn hóa địa phương.',
    });
    expect(touristProfiles.saveBio).toHaveBeenCalledWith(
      existing.id,
      'Tôi thích khám phá văn hóa địa phương.',
    );
  });

  it('rejects bio updates for non-tourist accounts', async () => {
    const existing = user({ role: UserRole.ADMIN });
    repository.findById.mockResolvedValue(existing);

    await expect(
      service.updateMyProfile(existing.id, { bio: 'Không hợp lệ' } as never),
    ).rejects.toBeInstanceOf(AuthorizationDeniedException);
    expect(touristProfiles.saveBio).not.toHaveBeenCalled();
  });

  it('returns a deduplicated map of user summaries by ids', async () => {
    const summary = {
      id: '11111111-1111-4111-8111-111111111111',
      username: 'owner1',
      email: 'owner1@example.com',
      displayName: 'Nguyễn Văn An',
      firstName: 'An',
      lastName: 'Nguyễn',
    };
    repository.findSummariesByIds.mockResolvedValue([summary]);

    const result = await service.findSummariesByIds([summary.id, summary.id]);

    expect(repository.findSummariesByIds).toHaveBeenCalledWith([summary.id]);
    expect(result.get(summary.id)).toEqual(summary);
    await expect(service.findSummariesByIds([])).resolves.toEqual(new Map());
  });

  it('hashes a replacement password before saving', async () => {
    const existing = user();
    repository.findById.mockResolvedValue(existing);
    passwordHasher.hash.mockResolvedValue('$2b$12$replacement');
    saveUser.mockImplementation(async (value) => value);

    await service.resetPassword(existing.id, { newPassword: 'NewPassword123' });

    expect(existing.passwordHash).toBe('$2b$12$replacement');
    expect(saveUser).toHaveBeenCalledWith(existing);
  });
});
