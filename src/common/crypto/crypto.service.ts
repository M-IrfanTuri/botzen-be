import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';

export interface EncryptedData {
  encryptedText: string;
  iv: string;
  authTag: string;
}

@Injectable()
export class CryptoService {
  private readonly logger = new Logger(CryptoService.name);
  private readonly algorithm = 'aes-256-gcm';
  // Standard recommended IV length for AES-GCM is 12 bytes (96 bits) per NIST SP 800-38D
  private readonly ivLength = 12;
  private readonly secretKey: Buffer;

  constructor(private configService: ConfigService) {
    const rawKey = this.configService.get<string>('ENCRYPTION_KEY');

    if (!rawKey) {
      throw new Error(
        'FATAL: ENCRYPTION_KEY environment variable is required and cannot be empty.',
      );
    }

    // Derive exactly 32 bytes (256 bits)
    this.secretKey = crypto.createHash('sha256').update(rawKey).digest();
  }

  /**
   * Encrypts plaintext using AES-256-GCM with a fresh 12-byte IV.
   */
  encrypt(plainText: string): EncryptedData {
    if (!plainText) {
      throw new Error('Plaintext cannot be empty');
    }

    const iv = crypto.randomBytes(this.ivLength);
    const cipher = crypto.createCipheriv(this.algorithm, this.secretKey, iv);

    let encrypted = cipher.update(plainText, 'utf8', 'hex');
    encrypted += cipher.final('hex');
    const authTag = cipher.getAuthTag().toString('hex');

    return {
      encryptedText: encrypted,
      iv: iv.toString('hex'),
      authTag,
    };
  }

  /**
   * Compact encryption string representation: ivHex:authTagHex:encryptedHex
   */
  encryptCompact(plainText: string): string {
    const enc = this.encrypt(plainText);
    return `${enc.iv}:${enc.authTag}:${enc.encryptedText}`;
  }

  /**
   * Decrypts AES-256-GCM ciphertext and validates authentication tag.
   */
  decrypt(encryptedText: string, ivHex: string, authTagHex: string): string {
    if (!encryptedText || !ivHex || !authTagHex) {
      throw new Error('Invalid arguments: encryptedText, iv, and authTag are all required');
    }

    const iv = Buffer.from(ivHex, 'hex');
    const authTag = Buffer.from(authTagHex, 'hex');
    const decipher = crypto.createDecipheriv(this.algorithm, this.secretKey, iv);

    decipher.setAuthTag(authTag);
    let decrypted = decipher.update(encryptedText, 'hex', 'utf8');
    decrypted += decipher.final('utf8');

    return decrypted;
  }

  /**
   * Decrypts compact format (ivHex:authTagHex:encryptedHex)
   */
  decryptCompact(compactString: string): string {
    const parts = compactString.split(':');
    if (parts.length !== 3) {
      throw new Error('Invalid compact encrypted string format. Expected iv:authTag:encryptedText');
    }
    const [ivHex, authTagHex, encryptedHex] = parts;
    return this.decrypt(encryptedHex, ivHex, authTagHex);
  }

  /**
   * Masks a secret string for safe display in UI/API responses (e.g. sk-1234...abcd)
   */
  maskSecret(secret: string): string {
    if (!secret || secret.length <= 8) {
      return '********';
    }
    return `${secret.slice(0, 4)}...${secret.slice(-4)}`;
  }
}
