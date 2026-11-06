import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class TablesService {
  constructor(private prisma: PrismaService) {}

  async findByBot(botId: string) {
    const tables = await this.prisma.customTable.findMany({
      where: { botId },
      include: {
        rows: { take: 100, orderBy: { createdAt: 'desc' } },
      },
      orderBy: { createdAt: 'desc' },
    });

    return tables.map((t) => ({
      id: t.id,
      name: t.name,
      slug: t.slug,
      description: t.description || '',
      columns: t.columns,
      rows: t.rows.map((r) => ({
        id: r.id,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
        ...((r.data as any) || {}),
      })),
    }));
  }

  async createTable(data: { botId: string; name: string; description?: string; columns: any[] }) {
    const slug = data.name.toLowerCase().replace(/[^a-z0-9]/g, '_') + '_' + Math.floor(Math.random() * 1000);
    return this.prisma.customTable.create({
      data: {
        botId: data.botId,
        name: data.name,
        slug,
        description: data.description,
        columns: data.columns,
      },
    });
  }

  async addRow(tableId: string, rowData: Record<string, any>) {
    const row = await this.prisma.tableRow.create({
      data: {
        tableId,
        data: rowData,
      },
    });
    return {
      id: row.id,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      ...(rowData || {}),
    };
  }

  async updateRow(tableId: string, rowId: string, rowData: Record<string, any>) {
    const existing = await this.prisma.tableRow.findUnique({ where: { id: rowId } });
    if (!existing) throw new NotFoundException('Row not found');

    const updatedData = { ...((existing.data as any) || {}), ...rowData };
    const row = await this.prisma.tableRow.update({
      where: { id: rowId },
      data: { data: updatedData },
    });

    return {
      id: row.id,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      ...updatedData,
    };
  }

  async deleteRow(rowId: string) {
    return this.prisma.tableRow.delete({
      where: { id: rowId },
    });
  }

  async deleteTable(tableId: string) {
    return this.prisma.customTable.delete({
      where: { id: tableId },
    });
  }
}

