import { useQuery } from '@tanstack/react-query';
import { useUserScope, schoolKeys } from '@/lib/queryKeys.school';
import { fetchQuarterlyAverages } from './services/api';
import { usePagination } from './hooks/usePagination';
import { TablePager } from './TablePager';

const QUARTERS = ['q1', 'q2', 'q3', 'q4'] as const;
const HEADERS = ['LRN', 'Student Name', 'Q1', 'Q2', 'Q3', 'Q4'];

export const QuarterlyAverages = ({ classId }: { classId: number }) => {
  const scope = useUserScope();
  const { data, error, isPending } = useQuery({
    queryKey: schoolKeys.teacher.quarterlyAverages(scope, { classId }),
    queryFn: () => fetchQuarterlyAverages(classId),
    enabled: scope.userId !== null,
  });
  const rows = data ?? [];

  const pager = usePagination(rows, String(classId));
  const message = isPending
    ? 'Loading students...'
    : error?.message || (rows.length === 0 ? 'No students found for this class' : '');

  return (
    <div className="bg-white rounded-lg border border-gray-200">
      <div className="overflow-x-auto">
        <table className="w-full min-w-150">
          <thead className="bg-gray-100">
            <tr>
              {HEADERS.map((header) => (
                <th key={header} className={`px-6 py-3 ${header === 'LRN' ? 'text-left' : 'text-center'} text-sm font-bold text-gray-900 uppercase tracking-wider`}>
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200">
            {message ? (
              <tr>
                <td colSpan={HEADERS.length} className="px-6 py-8 text-center text-gray-500">
                  {message}
                </td>
              </tr>
            ) : (
              pager.pageItems.map((row) => (
                <tr key={row.student_id} className="hover:bg-gray-50 text-sm text-gray-900">
                  <td className="px-6 py-4 whitespace-nowrap text-left">{row.lrn_number}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-center">{`${row.fname} ${row.lname}`}</td>
                  {QUARTERS.map((quarter) => (
                    <td key={quarter} className="px-6 py-4 text-center">
                      {row[quarter] ?? '\u2014'}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <TablePager {...pager} />
    </div>
  );
};
