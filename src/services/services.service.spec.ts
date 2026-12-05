import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ServicesService } from './services.service';
import { ServicesRepository } from './services.repository';

describe('ServicesService', () => {
  let service: ServicesService;

  const repo = {
    createService: vi.fn(),
    findAllServices: vi.fn(),
    findOneService: vi.fn(),
    updateService: vi.fn(),
    deleteService: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const moduleRef = await Test.createTestingModule({
      providers: [
        ServicesService,
        { provide: ServicesRepository, useValue: repo },
      ],
    }).compile();

    service = moduleRef.get(ServicesService);
  });

  describe('findAllServices', () => {
    it('la lista pública solo trae servicios activos', async () => {
      repo.findAllServices.mockResolvedValue([
        { id: 's1', name: 'Corte', price: 6500, active: true },
        { id: 's2', name: 'Color viejo', price: 9000, active: false },
      ]);

      const result = await service.findAllServices();

      expect(repo.findAllServices).toHaveBeenCalled();
      expect(result).toEqual([
        { id: 's1', name: 'Corte', price: 6500, active: true },
      ]);
    });
  });

  describe('updateService', () => {
    it('se puede desactivar un servicio con PATCH', async () => {
      repo.updateService.mockResolvedValue({
        id: 's1',
        name: 'Corte',
        price: 6500,
        active: false,
      });

      const result = await service.updateService('s1', { active: false });

      expect(repo.updateService).toHaveBeenCalledWith('s1', { active: false });
      expect(result).toMatchObject({ id: 's1', active: false });
    });
  });
});
