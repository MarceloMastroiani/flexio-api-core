import {
  ConflictException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { CreateServiceDto } from './dto/create-service.dto';
import { UpdateServiceDto } from './dto/update-service.dto';
import { ServicesRepository } from './services.repository';

@Injectable()
export class ServicesService {
  constructor(private readonly serviceRepository: ServicesRepository) {}

  // Create a service
  async createService(createServiceDto: CreateServiceDto) {
    const newService =
      await this.serviceRepository.createService(createServiceDto);

    if (!newService) {
      throw new InternalServerErrorException('Failed to create service');
    }

    return newService;
  }

  // Catálogo público: solo servicios activos
  async findAllServices() {
    const services = await this.serviceRepository.findAllServices();
    return services.filter((service) => service.active);
  }

  // Listado completo para administración (incluye inactivos)
  async findAllServicesAdmin() {
    return this.serviceRepository.findAllServices();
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
  async updateService(id: string, updateServiceDto: UpdateServiceDto) {
    const updatedService = await this.serviceRepository.updateService(
      id,
      updateServiceDto,
    );

    if (!updatedService) {
      throw new NotFoundException('Service not found');
    }

    return updatedService;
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
