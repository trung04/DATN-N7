import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { PlacesService } from './places.service';
import {
  EmptyPlaceTaxonomyUpdateException,
  PlaceTaxonomyCodeConflictException,
  PlaceTaxonomyInUseException,
  PlaceTaxonomyNotFoundException,
} from '../exceptions/place.exceptions';
import {
  PLACE_TAXONOMY_REPOSITORY,
  type PlaceTaxonomyData,
  type PlaceTaxonomyKind,
  type PlaceTaxonomyRepository,
} from '../interfaces/place-taxonomy.repository.interface';

@Injectable()
export class PlaceTaxonomiesService {
  private readonly logger = new Logger(PlaceTaxonomiesService.name);

  constructor(
    @Inject(PLACE_TAXONOMY_REPOSITORY)
    private readonly repository: PlaceTaxonomyRepository,
    @Optional()
    private readonly places?: PlacesService,
  ) {}

  list(kind: PlaceTaxonomyKind): Promise<PlaceTaxonomyData[]> {
    return this.repository.list(kind);
  }

  async create(
    kind: PlaceTaxonomyKind,
    input: { code: string; name: string; description?: string | null },
  ): Promise<PlaceTaxonomyData> {
    const code = input.code.trim().toUpperCase();
    if (await this.repository.findByCode(kind, code)) {
      throw new PlaceTaxonomyCodeConflictException(kind, code);
    }
    return this.repository.create(kind, {
      code,
      name: input.name.trim(),
      description: this.normalizeNullable(input.description),
    });
  }

  async update(
    kind: PlaceTaxonomyKind,
    id: string,
    input: { name?: string; description?: string | null },
  ): Promise<PlaceTaxonomyData> {
    const existing = await this.require(kind, id);
    if (input.name === undefined && input.description === undefined) {
      throw new EmptyPlaceTaxonomyUpdateException();
    }
    const updated = await this.repository.update(kind, existing.id, {
      name: input.name?.trim() ?? existing.name,
      description:
        input.description === undefined
          ? existing.description
          : this.normalizeNullable(input.description),
    });
    if (this.places && this.repository.findReferencedPlaceIds) {
      try {
        const affectedPlaceIds = await this.repository.findReferencedPlaceIds(
          kind,
          existing.id,
        );
        for (const placeId of affectedPlaceIds) {
          this.places.notifyCatalogChanged({ placeId, operation: 'UPSERT' });
        }
      } catch (error) {
        this.logger.warn(
          `Failed to enqueue catalog resync after taxonomy update: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
    return updated;
  }

  async delete(kind: PlaceTaxonomyKind, id: string): Promise<void> {
    await this.require(kind, id);
    const references = await this.repository.countReferences(kind, id);
    if (references.places || references.preferences) {
      throw new PlaceTaxonomyInUseException(kind, references);
    }
    await this.repository.delete(kind, id);
  }

  private async require(kind: PlaceTaxonomyKind, id: string): Promise<PlaceTaxonomyData> {
    const value = await this.repository.findById(kind, id);
    if (!value) throw new PlaceTaxonomyNotFoundException(kind, id);
    return value;
  }

  private normalizeNullable(value?: string | null): string | null {
    if (value === undefined || value === null) return null;
    return value.trim() || null;
  }
}
