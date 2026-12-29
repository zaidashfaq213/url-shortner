import { z } from 'zod';

// URL validation schema - only allow Google Search URLs
export const shortenUrlSchema = z.object({
  url: z
    .string()
    .url('Invalid URL format')
    .refine(
      (url) => {
        const parsed = new URL(url);
        const allowedHosts = [
          'www.google.com',
          'google.com',
          'www.google.co.in',
          'google.co.in',
        ];
        return (
          allowedHosts.includes(parsed.hostname) &&
          parsed.pathname.startsWith('/search')
        );
      },
      {
        message: 'Only Google Search URLs are allowed',
      }
    ),
});

export type ShortenUrlInput = z.infer<typeof shortenUrlSchema>;
