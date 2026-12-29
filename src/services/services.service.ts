import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CreateServiceDto } from './dto/create-service.dto';
import { UpdateServiceDto } from './dto/update-service.dto';
import { ServicesRepository } from './services.repository';

@Injectable()
export class ServicesService {
  constructor(private readonly serviceRepository: ServicesRepository) {}

  // Create a service
  createService(createServiceDto: CreateServiceDto) {
    return this.serviceRepository.createService(createServiceDto);
  }

  // Catálogo público: solo servicios activos
  findAllServices() {
    return this.serviceRepository.findAllServices(true);
  }

  // Listado completo para administración (incluye inactivos)
  findAllServicesAdmin() {
    return this.serviceRepository.findAllServices(false);
  }

  // Find a service by id
  async findOneService(id: string) {
    const service = await this.serviceRepository.findOneService(id);

    if (!service) {
      throw new NotFoundException('Service not found');
    }

    return service;
  }

  // Update a service
  updateService(id: string, updateServiceDto: UpdateServiceDto) {
    return this.serviceRepository.updateService(id, updateServiceDto);
  }

  async deleteService(id: string) {
    const existing = await this.serviceRepository.findOneService(id);
    if (!existing) {
      throw new NotFoundException('Service not found');
    }

    const usage = await this.serviceRepository.countAppointmentUsage(id);
    if (usage > 0) {
      throw new ConflictException(
        'Service is used in appointments, deactivate it instead',
      );
    }

    return this.serviceRepository.deleteService(id);
  }
}
