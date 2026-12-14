import { getSupabaseConfig } from './_lib/auth.js';

export default {
  async fetch(request) {
    if (request.method.toUpperCase() !== 'GET') {
      return Response.json(
        { error: 'Método não permitido.' },
        { status: 405, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const { url, key } = getSupabaseConfig();
    if (!url || !key) {
      return Response.json(
        { error: 'Variáveis de integração do Supabase não configuradas.' },
        { status: 500, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    return Response.json(
      { supabaseUrl: url, supabaseKey: key },
      {
        status: 200,
        headers: {
          'Cache-Control': 'public, max-age=300, stale-while-revalidate=86400',
        },
      }
    );
  },
};
