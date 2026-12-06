import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PAGE_SIZE } from './hooks/usePagination';

interface TablePagerProps {
  page: number;
  totalPages: number;
  total: number;
  setPage: (page: number) => void;
}

export const TablePager = ({ page, totalPages, total, setPage }: TablePagerProps) =>
  total > PAGE_SIZE ? (
    <div className="flex items-center justify-between border-t border-gray-200 p-3">
      <span className="text-sm text-gray-500">
        Page {page} of {totalPages} ({total} students)
      </span>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" aria-label="Previous page" onClick={() => setPage(page - 1)} disabled={page <= 1}>
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <Button variant="outline" size="sm" aria-label="Next page" onClick={() => setPage(page + 1)} disabled={page >= totalPages}>
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  ) : null;
