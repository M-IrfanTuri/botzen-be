import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';

interface StoredTableRow {
  id: string;
  tableId: string;
  data: Record<string, any>;
  createdAt: string;
  updatedAt: string;
}

export interface StoredCustomTable {
  id: string;
  botId: string;
  name: string;
  slug: string;
  description: string;
  columns: any[];
  createdAt: string;
  updatedAt: string;
}

@Injectable()
export class TablesService implements OnModuleInit {
  private readonly logger = new Logger(TablesService.name);
  private readonly vaultFilePath = path.join(
    process.cwd(),
    '.data',
    'tables-vault.json',
  );
  private tables: StoredCustomTable[] = [];
  private rows: StoredTableRow[] = [];

  constructor(
    private readonly prisma: PrismaService,
    private readonly workspacesService: WorkspacesService,
  ) {}

  private async authorizeTableAccess(
    user: AuthenticatedUser,
    tableId: string,
    requireWrite = false,
  ) {
    let botId: string | null = null;
    if (this.usePrisma) {
      try {
        const table = await this.prisma.customTable.findUnique({
          where: { id: tableId },
          select: { botId: true },
        });
        if (table) {
          botId = table.botId;
        }
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    if (!botId) {
      const local = this.tables.find((t) => t.id === tableId);
      if (local) {
        botId = local.botId;
      }
    }

    if (!botId) {
      throw new NotFoundException(`Table ${tableId} not found`);
    }

    await this.workspacesService.authorizeBotAccess(user, botId, {
      requireWrite,
    });
  }

  private async validateRowAgainstSchema(
    tableId: string,
    rowData: Record<string, any>,
    isPartial = false,
  ): Promise<void> {
    if (!rowData || typeof rowData !== 'object' || Array.isArray(rowData)) {
      throw new BadRequestException('Row payload must be a JSON object');
    }

    let columns: any[] = [];
    if (this.usePrisma) {
      try {
        const table = await this.prisma.customTable.findUnique({
          where: { id: tableId },
          select: { columns: true },
        });
        if (table && Array.isArray(table.columns)) {
          columns = table.columns as any[];
        }
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }
    if (columns.length === 0) {
      const local = this.tables.find((t) => t.id === tableId);
      if (local && Array.isArray(local.columns)) {
        columns = local.columns;
      }
    }

    for (const col of columns) {
      const key = col?.name || col?.key;
      if (!key) continue;
      const val = rowData[key];
      if (!isPartial && col?.required && (val === undefined || val === null || val === '')) {
        throw new BadRequestException(`Missing required column "${key}"`);
      }
      if (val !== undefined && val !== null && col?.type === 'number' && Number.isNaN(Number(val))) {
        throw new BadRequestException(`Column "${key}" must be a valid number`);
      }
    }
  }

  onModuleInit() {
    this.loadVault();
  }

  private get usePrisma(): boolean {
    return this.prisma.isDatabaseConnected;
  }

  private loadVault() {
    try {
      const dir = path.dirname(this.vaultFilePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      if (fs.existsSync(this.vaultFilePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.vaultFilePath, 'utf8'));
        this.tables = Array.isArray(parsed.tables) ? parsed.tables : [];
        this.rows = Array.isArray(parsed.rows) ? parsed.rows : [];
      }
    } catch (err: any) {
      this.logger.warn(`Failed to load tables vault: ${err.message}`);
    }
  }

  private persistVault() {
    try {
      const dir = path.dirname(this.vaultFilePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const tempPath = `${this.vaultFilePath}.tmp`;
      fs.writeFileSync(
        tempPath,
        JSON.stringify({ tables: this.tables, rows: this.rows }, null, 2),
        'utf8',
      );
      fs.renameSync(tempPath, this.vaultFilePath);
    } catch (err: any) {
      this.logger.warn(`Failed to persist tables vault: ${err.message}`);
    }
  }

  async findByBot(user: AuthenticatedUser, botId: string) {
    await this.workspacesService.authorizeBotAccess(user, botId);
    if (this.usePrisma) {
      try {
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
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    const botTables = this.tables.filter((t) => t.botId === botId);
    return botTables.map((t) => ({
      id: t.id,
      name: t.name,
      slug: t.slug,
      description: t.description || '',
      columns: t.columns,
      rows: this.rows
        .filter((r) => r.tableId === t.id)
        .map((r) => ({
          id: r.id,
          createdAt: r.createdAt,
          updatedAt: r.updatedAt,
          ...(r.data || {}),
        })),
    }));
  }

  async createTable(
    user: AuthenticatedUser,
    data: {
      botId: string;
      name: string;
      description?: string;
      columns: any[];
    },
  ) {
    await this.workspacesService.authorizeBotAccess(user, data.botId, {
      requireWrite: true,
    });
    const slug =
      data.name.toLowerCase().replace(/[^a-z0-9]/g, '_') +
      '_' +
      Math.floor(Math.random() * 1000);

    if (this.usePrisma) {
      try {
        return await this.prisma.customTable.create({
          data: {
            botId: data.botId,
            name: data.name,
            slug,
            description: data.description,
            columns: data.columns,
          },
        });
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    const nowIso = new Date().toISOString();
    const created: StoredCustomTable = {
      id: crypto.randomUUID(),
      botId: data.botId,
      name: data.name,
      slug,
      description: data.description || '',
      columns: data.columns || [],
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    this.tables.unshift(created);
    this.persistVault();
    return { ...created, rows: [] };
  }

  async updateColumns(user: AuthenticatedUser, tableId: string, columns: any[]) {
    await this.authorizeTableAccess(user, tableId, true);
    if (this.usePrisma) {
      try {
        const updated = await this.prisma.customTable.update({
          where: { id: tableId },
          data: { columns },
        });
        return updated;
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    const idx = this.tables.findIndex((t) => t.id === tableId);
    if (idx === -1) {
      throw new NotFoundException(`Table ${tableId} not found`);
    }
    this.tables[idx] = {
      ...this.tables[idx],
      columns: Array.isArray(columns) ? columns : [],
      updatedAt: new Date().toISOString(),
    };
    this.persistVault();
    return this.tables[idx];
  }

  async addRow(user: AuthenticatedUser, tableId: string, rowData: Record<string, any>) {
    await this.authorizeTableAccess(user, tableId, true);
    await this.validateRowAgainstSchema(tableId, rowData, false);
    if (this.usePrisma) {
      try {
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
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    const nowIso = new Date().toISOString();
    const row: StoredTableRow = {
      id: crypto.randomUUID(),
      tableId,
      data: rowData || {},
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.rows.unshift(row);
    this.persistVault();

    return {
      id: row.id,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      ...(rowData || {}),
    };
  }

  async updateRow(
    user: AuthenticatedUser,
    tableId: string,
    rowId: string,
    rowData: Record<string, any>,
  ) {
    await this.authorizeTableAccess(user, tableId, true);
    await this.validateRowAgainstSchema(tableId, rowData, true);
    if (this.usePrisma) {
      try {
        const existing = await this.prisma.tableRow.findFirst({
          where: { id: rowId, tableId },
        });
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
      } catch (err) {
        if (err instanceof NotFoundException) throw err;
        this.prisma.isDatabaseConnected = false;
      }
    }

    const idx = this.rows.findIndex((r) => r.id === rowId && r.tableId === tableId);
    if (idx === -1) throw new NotFoundException('Row not found');

    const current = this.rows[idx];
    const updatedData = { ...(current.data || {}), ...rowData };
    current.data = updatedData;
    current.updatedAt = new Date().toISOString();
    this.persistVault();

    return {
      id: current.id,
      createdAt: current.createdAt,
      updatedAt: current.updatedAt,
      ...updatedData,
    };
  }

  async deleteRow(user: AuthenticatedUser, tableId: string, rowId: string) {
    await this.authorizeTableAccess(user, tableId, true);
    if (this.usePrisma) {
      try {
        const existing = await this.prisma.tableRow.findFirst({
          where: { id: rowId, tableId },
        });
        if (!existing) throw new NotFoundException('Row not found');
        return await this.prisma.tableRow.delete({
          where: { id: rowId },
        });
      } catch (err) {
        if (err instanceof NotFoundException) throw err;
        this.prisma.isDatabaseConnected = false;
      }
    }

    const idx = this.rows.findIndex((r) => r.id === rowId && r.tableId === tableId);
    if (idx === -1) throw new NotFoundException('Row not found');
    this.rows.splice(idx, 1);
    this.persistVault();
    return { success: true, id: rowId };
  }

  async deleteTable(user: AuthenticatedUser, tableId: string) {
    await this.authorizeTableAccess(user, tableId, true);
    if (this.usePrisma) {
      try {
        return await this.prisma.customTable.delete({
          where: { id: tableId },
        });
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    this.tables = this.tables.filter((t) => t.id !== tableId);
    this.rows = this.rows.filter((r) => r.tableId !== tableId);
    this.persistVault();
    return { success: true, id: tableId };
  }
}
