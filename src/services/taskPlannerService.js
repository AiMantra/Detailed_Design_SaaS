import api from './api';
import { withAimantraSubCompanyParams } from '../constants/projectSources';

function buildPlannerUrl(query) {
  const params = withAimantraSubCompanyParams({
    ...query,
    _t: Date.now(),
  });
  const qs = new URLSearchParams(
    Object.entries(params).reduce((acc, [key, value]) => {
      if (value !== undefined && value !== null && value !== "") {
        acc[key] = String(value);
      }
      return acc;
    }, {})
  ).toString();
  return `/tl-planner-report/?${qs}`;
}

export const taskPlannerService = {
  getTaskPlanners: async (user, activeTab, date) => {
    try {
      const empCode = user?.emp_code;
      let url = "";

      if (user?.role === "ACCOUNT" || user?.role === "ADMIN") {
        if (activeTab === "My Tasks") {
          url = buildPlannerUrl({ emp_code: empCode, date });
        } else if (activeTab === "TL Tasks") {
          url = buildPlannerUrl({ tl_code: "null", emp_code: "null", date });
        } else {
          url = buildPlannerUrl({ tl_code: "null", emp_code: "null", date });
        }
      } else if (user?.role === "TL") {
        if (activeTab === "My Tasks") {
          url = buildPlannerUrl({ emp_code: empCode, date });
        } else {
          url = buildPlannerUrl({ tl_code: empCode, date });
        }
      } else {
        url = buildPlannerUrl({ emp_code: empCode, date });
      }

      const response = await api.get(url);
      return response.data;
    } catch (error) {
      console.error(error);
      throw error;
    }
  },
};
