import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  ValueTransformer,
} from 'typeorm';

const decimalTransformer: ValueTransformer = {
  to: (value: number | null) => value,
  from: (value: string | null) => (value === null ? null : Number(value)),
};

export enum PlaceReviewSourceType {
  SOURCE_IMPORT = 'SOURCE_IMPORT',
  USER = 'USER',
  GUEST = 'GUEST',
}

export enum PlaceReviewStatus {
  VISIBLE = 'VISIBLE',
  HIDDEN = 'HIDDEN',
  PENDING = 'PENDING',
}

@Entity({ name: 'places_review' })
@Index(
  'IDX_places_review_place_visible_occurred',
  ['placeId', 'occurredAt', 'id'],
  { where: '"deleted_at" IS NULL AND "status" = \'VISIBLE\'' },
)
@Index('IDX_places_review_place_rating', ['placeId', 'rating'], {
  where: '"deleted_at" IS NULL AND "status" = \'VISIBLE\'',
})
@Index('IDX_places_review_user_id', ['userId'], {
  where: '"user_id" IS NOT NULL AND "deleted_at" IS NULL',
})
@Index('UQ_places_review_source_id_active', ['sourceReviewId'], {
  unique: true,
  where: '"source_review_id" IS NOT NULL AND "deleted_at" IS NULL',
})
export class PlaceReviewEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'place_id', type: 'uuid' })
  placeId: string;

  @Column({ name: 'user_id', type: 'uuid', nullable: true })
  userId: string | null;

  @Column({
    name: 'source_review_id',
    type: 'varchar',
    length: 120,
    nullable: true,
  })
  sourceReviewId: string | null;

  @Column({
    name: 'source_type',
    type: 'varchar',
    length: 20,
    default: PlaceReviewSourceType.USER,
  })
  sourceType: PlaceReviewSourceType;

  @Column({
    type: 'numeric',
    precision: 2,
    scale: 1,
    transformer: decimalTransformer,
  })
  rating: number;

  @Column({ type: 'text' })
  content: string;

  @Column({
    type: 'varchar',
    length: 20,
    default: PlaceReviewStatus.VISIBLE,
  })
  status: PlaceReviewStatus;

  @Column({
    name: 'occurred_at',
    type: 'timestamptz',
    default: () => 'now()',
  })
  occurredAt: Date;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt: Date | null;
}
