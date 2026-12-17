import {
  ConflictException,
  HttpException,
  HttpStatus,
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
  async createService(createServiceDto: CreateServiceDto) {
    const newService =
      await this.serviceRepository.createService(createServiceDto);

    if (!newService) {
      throw new HttpException(
        'Failed to create service',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    return newService;
  }

  // Catálogo público: solo servicios activos
  async findAllServices() {
    const services = await this.serviceRepository.findAllServices();

    if (!services) {
      throw new HttpException('No services found', HttpStatus.NOT_FOUND);
    }

    return services.filter((service) => service.active);
  }

  // Listado completo para administración (incluye inactivos)
  async findAllServicesAdmin() {
    const services = await this.serviceRepository.findAllServices();

    if (!services) {
      throw new HttpException('No services found', HttpStatus.NOT_FOUND);
    }

    return services;
  }

  // Find a service by id
  async findOneService(id: string) {
    const service = await this.serviceRepository.findOneService(id);

    if (!service) {
      throw new HttpException('Service not found', HttpStatus.NOT_FOUND);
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
      throw new HttpException(
        'Failed to update service',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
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
