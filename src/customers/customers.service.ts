import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { CreateCustomerDto } from './dto/create-customer.dto';
import { UpdateCustomerDto } from './dto/update-customer.dto';
import { CustomersRepository } from './customers.repository';

@Injectable()
export class CustomersService {
  constructor(private readonly customersRepository: CustomersRepository) {}

  async createCustomer(createCustomerDto: CreateCustomerDto) {
    if (!createCustomerDto.phone && !createCustomerDto.email) {
      throw new BadRequestException('Phone or email is required');
    }

    // Verificar si el teléfono ya existe
    if (createCustomerDto.phone) {
      const verifiedCustomer = await this.customersRepository.findByPhone(
        createCustomerDto.phone,
      );
      if (verifiedCustomer) {
        throw new BadRequestException('Phone already exists');
      }
    }
    // Verificar si el email ya existe
    if (createCustomerDto.email) {
      const verifiedCustomer = await this.customersRepository.findByEmail(
        createCustomerDto.email,
      );
      if (verifiedCustomer) {
        throw new BadRequestException('Email already exists');
      }
    }

    // Crear el nuevo cliente si no existe un cliente con el mismo teléfono o email
    const newCustomer =
      await this.customersRepository.create(createCustomerDto);

    if (!newCustomer) {
      throw new InternalServerErrorException('Failed to create customer');
    }

    return newCustomer;
  }

  findAllCustomers() {
    return this.customersRepository.findAll();
  }

  async findOneCustomer(id: string) {
    const customer = await this.customersRepository.findById(id);

    if (!customer) {
      throw new NotFoundException('Customer not found');
    }

    return customer;
  }

  searchCustomersByName(query: string, limit = 5) {
    const trimmed = query.trim();
    const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 10);
    return this.customersRepository.searchByName(trimmed, safeLimit);
  }

  findByPhone(phone: string) {
    return this.customersRepository.findByPhone(phone);
  }

  findByEmail(email: string) {
    return this.customersRepository.findByEmail(email);
  }

  async updateCustomer(id: string, updateCustomerDto: UpdateCustomerDto) {
    const updatedCustomer = await this.customersRepository.update(
      id,
      updateCustomerDto,
    );

    if (!updatedCustomer) {
      throw new NotFoundException('Customer not found');
    }

    return updatedCustomer;
  }

  async removeCustomer(id: string) {
    const removedCustomer = await this.customersRepository.remove(id);

    if (!removedCustomer) {
      throw new NotFoundException('Customer not found');
    }

    return removedCustomer;
  }
}
