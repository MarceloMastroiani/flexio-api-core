import { Injectable } from '@nestjs/common';
import { PrismaService } from '../common/prisma/prisma.service';
import { CreateServiceDto } from './dto/create-service.dto';
import { UpdateServiceDto } from './dto/update-service.dto';

@Injectable()
export class ServicesRepository {
  constructor(private readonly prisma: PrismaService) {}

  async createService(createServiceDto: CreateServiceDto) {
    return this.prisma.service.create({
      data: createServiceDto,
    });
  }

  async findAllServices(activeOnly = false) {
    return this.prisma.service.findMany({
      ...(activeOnly ? { where: { active: true } } : {}),
    });
  }

  async findOneService(id: string) {
    return this.prisma.service.findUnique({
      where: { id },
    });
  }

  async updateService(id: string, updateServiceDto: UpdateServiceDto) {
    return this.prisma.service.update({
      where: { id },
      data: updateServiceDto,
    });
  }

  async countAppointmentUsage(id: string) {
    return this.prisma.appointment.count({
      where: { serviceId: id },
    });
  }

  async deleteService(id: string) {
    return this.prisma.service.delete({
      where: { id },
    });
  }
}
