import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { nanoid } from 'nanoid';
import { shortenUrlSchema } from '@/lib/validation';

// Prefer the configured public URL; fall back to the request origin. This
// avoids returning the internal bind address (e.g. http://0.0.0.0:3000) when
// the app runs behind a proxy or inside a container.
function getBaseUrl(request: NextRequest): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL;
  if (configured) return configured.replace(/\/$/, '');
  const forwardedHost = request.headers.get('x-forwarded-host');
  const forwardedProto = request.headers.get('x-forwarded-proto');
  if (forwardedHost) {
    return `${forwardedProto ?? 'https'}://${forwardedHost}`;
  }
  return request.nextUrl.origin;
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const validatedData = shortenUrlSchema.parse(body);
    const baseUrl = getBaseUrl(request);

    // Check if this URL already has a short code
    const existingUrl = await prisma.shortUrl.findFirst({
      where: {
        originalUrl: validatedData.url,
        isActive: true,
      },
    });

    if (existingUrl) {
      const shortUrl = `${baseUrl}/${existingUrl.shortCode}`;
      return NextResponse.json({
        shortUrl,
        shortCode: existingUrl.shortCode,
      });
    }

    // Generate unique short code
    let shortCode: string;
    let attempts = 0;
    const maxAttempts = 10;

    do {
      shortCode = nanoid(8);
      const existing = await prisma.shortUrl.findUnique({
        where: { shortCode },
      });
      if (!existing) break;
      attempts++;
    } while (attempts < maxAttempts);

    if (attempts >= maxAttempts) {
      return NextResponse.json(
        { error: 'Failed to generate unique short code' },
        { status: 500 }
      );
    }

    // Save to database
    const shortUrlRecord = await prisma.shortUrl.create({
      data: {
        originalUrl: validatedData.url,
        shortCode,
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), // 30 days
      },
    });

    const shortUrl = `${baseUrl}/${shortUrlRecord.shortCode}`;

    return NextResponse.json({
      shortUrl,
      shortCode: shortUrlRecord.shortCode,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0].message },
        { status: 400 }
      );
    }

    console.error('Error shortening URL:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
