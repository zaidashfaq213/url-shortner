import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const shortCode = searchParams.get('code');

    if (!shortCode) {
      return NextResponse.json(
        { error: 'Short code is required' },
        { status: 400 }
      );
    }

    const shortUrlRecord = await prisma.shortUrl.findUnique({
      where: { shortCode },
    });

    if (!shortUrlRecord) {
      return NextResponse.json(
        { error: 'Short URL not found' },
        { status: 404 }
      );
    }

    if (!shortUrlRecord.isActive) {
      return NextResponse.json(
        { error: 'Short URL is inactive' },
        { status: 410 }
      );
    }

    if (shortUrlRecord.expiresAt && new Date() > shortUrlRecord.expiresAt) {
      await prisma.shortUrl.update({
        where: { id: shortUrlRecord.id },
        data: { isActive: false },
      });
      return NextResponse.json(
        { error: 'Short URL has expired' },
        { status: 410 }
      );
    }

    // This endpoint is for internal use by the browser rendering service.
    // Allow it when called from localhost (single-host / dev setups) or when it
    // carries the shared internal token (used for container-to-container calls
    // in Docker, where the Host header is a service name like "app:3000").
    const host = request.headers.get('host');
    const isLocalhost =
      !host || host.startsWith('localhost') || host.startsWith('127.0.0.1');
    const internalToken = process.env.INTERNAL_API_TOKEN;
    const hasValidToken =
      !!internalToken &&
      request.headers.get('x-internal-token') === internalToken;

    if (!isLocalhost && !hasValidToken) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 403 }
      );
    }

    return NextResponse.json({
      originalUrl: shortUrlRecord.originalUrl,
      shortCode: shortUrlRecord.shortCode,
    });
  } catch (error) {
    console.error('Error resolving URL:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
