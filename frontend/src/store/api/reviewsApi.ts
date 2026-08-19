import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react';
import type {
  CreateReviewRequest,
  CreateReviewResponse,
  ReviewDetail,
  ReviewList,
  ReviewQuery,
  ReviewStatus,
} from '@/types/api';

export const reviewsApi = createApi({
  reducerPath: 'reviewsApi',
  baseQuery: fetchBaseQuery({ baseUrl: '/' }),
  tagTypes: ['Review', 'ReviewList'],
  endpoints: (builder) => ({
    createReview: builder.mutation<CreateReviewResponse, CreateReviewRequest>({
      query: (body) => ({
        url: 'reviews',
        method: 'POST',
        body,
      }),
      invalidatesTags: ['ReviewList'],
    }),

    getReview: builder.query<ReviewDetail, string>({
      query: (id) => `reviews/${id}`,
      providesTags: (_result, _error, id) => [{ type: 'Review', id }],
    }),

    listReviews: builder.query<ReviewList, ReviewQuery | void>({
      query: (params) => {
        const searchParams = new URLSearchParams();
        if (params?.page) searchParams.set('page', String(params.page));
        if (params?.limit) searchParams.set('limit', String(params.limit));
        if (params?.status) searchParams.set('status', params.status);
        if (params?.repository) searchParams.set('repository', params.repository);
        const qs = searchParams.toString();
        return qs ? `reviews?${qs}` : 'reviews';
      },
      providesTags: (result) =>
        result
          ? [
              ...result.items.map(({ id }) => ({ type: 'Review' as const, id })),
              { type: 'ReviewList' as const },
            ]
          : [{ type: 'ReviewList' as const }],
    }),

    stopReview: builder.mutation<{ id: string; status: ReviewStatus }, string>({
      query: (id) => ({
        url: `reviews/${id}/stop`,
        method: 'POST',
      }),
      invalidatesTags: (_result, _error, id) => [
        { type: 'Review', id },
        'ReviewList',
      ],
    }),
  }),
});

export const {
  useCreateReviewMutation,
  useGetReviewQuery,
  useListReviewsQuery,
  useStopReviewMutation,
} = reviewsApi;

export type { ReviewStatus };
